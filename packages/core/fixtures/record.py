#!/usr/bin/env python3
"""Record raw source responses for one Eastern slate day, then derive the Python
pipeline's golden outputs from exactly those recorded bytes.

Usage (from the repository root):

    python3 packages/core/fixtures/record.py record --day 2026-12-13
    python3 packages/core/fixtures/record.py replay --day 2026-12-13

``record`` runs the legacy Python pipelines (A: collect/audit/matchups/backtest,
B: collect_hobby_slate) against live sources with every HTTP response captured
at the ``urllib.request.urlopen`` layer. A URL is downloaded once per recording
session; repeated requests are served from that capture (the Python pipeline
already caches most repeated downloads with ``lru_cache``).

``replay`` re-runs the same pipelines fully offline with ``datetime.now`` frozen
at the recording timestamp and writes ``expected/*.json``. Goldens are always
produced by replay, so they derive only from the committed fixture bytes.

Trimming (applied before a response is saved, so goldens see the trimmed input):
- MoneyPuck ``teamGameByGame`` team CSVs: only ``situation == 5on5`` rows. The
  collector ignores every other situation.
- MoneyPuck ``teamPlayerGameByGame`` skater CSVs: only ``5on5``/``5on4`` rows and
  the ``SKATER_COLUMNS`` columns. ``situational_toi`` reads nothing else.
- Every body is stored gzip-compressed.

``retrim`` re-applies the (idempotent) trimming rules to already-saved bodies.

The legacy Python code and ``data/`` are never modified: inputs taken from
``data/`` (pregame archives dated before the slate day, coaching library) are
copied into ``<day>/inputs/`` so the fixture stays stable as the bot commits.
"""
from __future__ import annotations

import argparse
import csv
import datetime as _dt
import gzip
import hashlib
import io
import json
import os
import shutil
import subprocess
import sys
import tempfile
import threading
import time
import urllib.error
import urllib.request
from email.message import Message
from pathlib import Path

ROOT = Path(__file__).resolve().parents[3]
HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(ROOT))

_REAL_URLOPEN = urllib.request.urlopen
_REAL_SLEEP = time.sleep
_REAL_RUN = subprocess.run
_LOCK = threading.Lock()


def url_key(url: str) -> str:
    return hashlib.sha256(url.encode("utf-8")).hexdigest()[:20]


SKATER_COLUMNS = ("playerId", "name", "gameId", "playerTeam", "opposingTeam", "gameDate",
                  "position", "situation", "icetime", "shifts")


def trim(url: str, body: bytes) -> tuple[bytes, str | None]:
    keep, columns = None, None
    if "/moneypuck/playerData/teamGameByGame/" in url:
        keep, rule = {"5on5"}, "moneypuck_team_5on5_rows_only"
    elif "/moneypuck/playerData/teamPlayerGameByGame/" in url:
        keep, rule = {"5on5", "5on4"}, "moneypuck_skater_5on5_5on4_rows_and_used_columns_only"
        columns = SKATER_COLUMNS
    if keep is None:
        return body, None
    text = body.decode("utf-8-sig")
    reader = csv.reader(io.StringIO(text))
    header = next(reader)
    index = header.index("situation")
    picks = [header.index(c) for c in columns if c in header] if columns else list(range(len(header)))
    out = io.StringIO()
    writer = csv.writer(out, lineterminator="\n")
    writer.writerow([header[i] for i in picks])
    for row in reader:
        if len(row) > index and row[index] in keep:
            writer.writerow([row[i] for i in picks])
    return out.getvalue().encode("utf-8"), rule


class Response(io.BytesIO):
    def __init__(self, body: bytes, url: str, status: int = 200):
        super().__init__(body)
        self.url = url
        self.status = status
        self.headers = Message()

    def __enter__(self):
        return self

    def __exit__(self, *exc):
        self.close()
        return False


class Store:
    def __init__(self, folder: Path, live: bool):
        self.folder = folder
        self.live = live
        self.manifest_path = folder / "manifest.json"
        if self.manifest_path.exists():
            self.manifest = json.loads(self.manifest_path.read_text(encoding="utf-8"))
        else:
            self.manifest = {"responses": {}}
        self.misses: list[str] = []

    def save(self):
        self.manifest["responses"] = dict(sorted(self.manifest["responses"].items()))
        self.manifest_path.write_text(json.dumps(self.manifest, indent=2) + "\n", encoding="utf-8")

    def _body(self, entry: dict) -> bytes:
        return gzip.decompress((self.folder / entry["file"]).read_bytes())

    def urlopen(self, request, *args, **kwargs):
        url = request.full_url if isinstance(request, urllib.request.Request) else str(request)
        with _LOCK:
            entry = self.manifest["responses"].get(url)
        if entry is None and self.live:
            entry = self._record(request, url, *args, **kwargs)
        if entry is None:
            with _LOCK:
                self.misses.append(url)
            raise urllib.error.URLError(f"fixture not recorded: {url}")
        if entry.get("error"):
            raise urllib.error.URLError(entry["error"])
        body = self._body(entry)
        if entry["status"] >= 400:
            raise urllib.error.HTTPError(url, entry["status"], "recorded error", Message(), io.BytesIO(body))
        return Response(body, url, entry["status"])

    def _record(self, request, url, *args, **kwargs):
        status, error = 200, None
        try:
            with _REAL_URLOPEN(request, *args, **kwargs) as response:
                body = response.read()
        except urllib.error.HTTPError as exc:
            if exc.code == 429:
                raise  # let the legacy fetch() back off and retry; never cache throttling
            status, body = exc.code, exc.read() or b""
        except (urllib.error.URLError, TimeoutError, OSError) as exc:
            status, body, error = 0, b"", f"{type(exc).__name__}: {exc}"[:300]
        rule = None
        if status == 200:
            body, rule = trim(url, body)
        name = f"responses/{url_key(url)}.gz"
        (self.folder / "responses").mkdir(parents=True, exist_ok=True)
        (self.folder / name).write_bytes(gzip.compress(body, mtime=0))
        entry = {"status": status, "file": name, "bytes": len(body)}
        if rule:
            entry["trimmed"] = rule
        if error:
            entry["error"] = error
        with _LOCK:
            self.manifest["responses"][url] = entry
        return entry


def freeze_now(moment: _dt.datetime):
    class Frozen(_dt.datetime):
        @classmethod
        def now(cls, tz=None):
            value = moment if tz is None else moment.astimezone(tz)
            return cls.fromisoformat(value.isoformat()) if tz else cls.fromisoformat(moment.replace(tzinfo=None).isoformat())

    for name, module in list(sys.modules.items()):
        if (name.startswith("src.") or name.startswith("scripts.")) and getattr(module, "datetime", None) is _dt.datetime:
            module.datetime = Frozen


def run_module(argv: list[str]) -> int:
    """In-process stand-in for `python -m <module> ...` so urlopen patches apply."""
    import importlib
    module = importlib.import_module(argv[0])
    saved = sys.argv
    sys.argv = [argv[0], *argv[1:]]
    try:
        module.main()
        return 0
    except SystemExit as exc:
        print(f"[fixture] {argv[0]} exited: {exc}", file=sys.stderr)
        return 1 if exc.code not in (None, 0) else 0
    finally:
        sys.argv = saved


def fake_run(cmd, *args, check=False, **kwargs):
    if isinstance(cmd, list) and cmd[:2] == [sys.executable, "-m"]:
        code = run_module(cmd[2:])
        if check and code:
            raise subprocess.CalledProcessError(code, cmd)
        return subprocess.CompletedProcess(cmd, code)
    return _REAL_RUN(cmd, *args, check=check, **kwargs)


def pipelines(day: str, folder: Path, work: Path, moment: _dt.datetime, *, no_game: bool):
    import src.collect, src.audit, src.matchups, src.backtest, src.verified_coaches  # noqa: F401
    import src.team_assets, src.deployment, src.situational_toi, src.rolling_pressure  # noqa: F401
    import src.official_slate_verify, src.fetch_official_rosters, src.observed_lineups  # noqa: F401
    import scripts.build_current_slate_review, scripts.build_hobby_briefing, scripts.collect_hobby_slate  # noqa: F401
    freeze_now(moment)
    src.verified_coaches.ROOT = folder / "inputs"
    expected = work / "expected"
    expected.mkdir(parents=True, exist_ok=True)
    if not no_game:
        # Pipeline A (daily-data.yml), pregame mode, as-of = slate day.
        run_module(["src.collect", "--season", "2026", "--as-of", day,
                    "--output", str(expected / "latest.json")])
        latest = json.loads((expected / "latest.json").read_text(encoding="utf-8"))
        (expected / "audit.json").write_text(json.dumps(src.audit.audit(latest), indent=2) + "\n", encoding="utf-8")
        run_module(["src.matchups", "--input", str(expected / "latest.json"), "--date", day,
                    "--output", str(expected / "matchups.json")])
        archive = work / "pregame_archive"
        shutil.copytree(folder / "inputs" / "pregame_archive", archive)
        run_module(["src.backtest", "--matchups", str(expected / "matchups.json"),
                    "--snapshot", str(expected / "latest.json"), "--archive-dir", str(archive),
                    "--output", str(expected / "backtest_results.json")])
        created = archive / f"{day}.json"
        if created.exists():
            shutil.copy(created, expected / f"pregame_archive_{day}.json")
    # Pipeline B (hobby-daily.yml).
    hobby = work / "hobby"
    run_module(["scripts.collect_hobby_slate", "--day", day, "--output-dir", str(hobby)])
    for name in ("hobby_latest.json", "hobby_matchups.json", "hobby_briefing.json", "hobby_lineup_audit.json"):
        if (hobby / name).exists():
            shutil.copy(hobby / name, expected / name)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("mode", choices=("record", "replay", "retrim"))
    parser.add_argument("--day", required=True)
    parser.add_argument("--no-game", action="store_true", help="Slate day without NHL games: pipeline B only")
    args = parser.parse_args()
    day = _dt.date.fromisoformat(args.day).isoformat()
    folder = HERE / day
    folder.mkdir(parents=True, exist_ok=True)
    os.environ["MAINER_SOURCE_REVISION"] = "0000000"
    store = Store(folder, live=args.mode == "record")
    if args.mode == "retrim":
        for url, entry in store.manifest["responses"].items():
            if entry["status"] == 200:
                body, rule = trim(url, store._body(entry))
                if rule:
                    (folder / entry["file"]).write_bytes(gzip.compress(body, mtime=0))
                    entry.update(bytes=len(body), trimmed=rule)
        store.save()
        args.mode = "replay"
    if args.mode == "record":
        inputs = folder / "inputs"
        (inputs / "pregame_archive").mkdir(parents=True, exist_ok=True)
        (inputs / "data").mkdir(parents=True, exist_ok=True)
        shutil.copy(ROOT / "data/verified_coaching_library.json", inputs / "data/verified_coaching_library.json")
        for file in sorted((ROOT / "data/pregame_archive").glob("????-??-??.json")):
            if file.stem < day:
                shutil.copy(file, inputs / "pregame_archive" / file.name)
        moment = _dt.datetime.now(_dt.timezone.utc).replace(microsecond=0)
        store.manifest = {"day": day, "recorded_at_utc": moment.isoformat(), "no_game": args.no_game,
                          "responses": {}}
    else:
        moment = _dt.datetime.fromisoformat(store.manifest["recorded_at_utc"])
        args.no_game = bool(store.manifest.get("no_game"))
    urllib.request.urlopen = store.urlopen
    subprocess.run = fake_run
    if args.mode == "replay":
        time.sleep = lambda _seconds: None
    with tempfile.TemporaryDirectory() as tmp:
        work = Path(tmp)
        pipelines(day, folder, work, moment, no_game=args.no_game)
        if args.mode == "record":
            store.save()
        else:
            target = folder / "expected"
            shutil.rmtree(target, ignore_errors=True)
            target.mkdir()
            for file in sorted((work / "expected").iterdir()):
                (target / (file.name + ".gz")).write_bytes(gzip.compress(file.read_bytes(), mtime=0))
    if args.mode == "record":
        # Goldens always come from an offline replay of the saved bytes.
        _REAL_RUN([sys.executable, __file__, "replay", "--day", day, *(["--no-game"] if args.no_game else [])], check=True)
    else:
        print(json.dumps({"day": day, "unrecorded_urls": sorted(set(store.misses))[:20],
                          "expected": sorted(p.name for p in (folder / "expected").iterdir())}))


if __name__ == "__main__":
    main()
