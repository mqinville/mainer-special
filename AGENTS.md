# Repository Guidelines

## Project Overview
Mainer Special is a personal-research NHL data pipeline. It collects public NHL, MoneyPuck and GitHub-hosted game-log data, then produces date-scoped research: player L5/L10 history for the markets `sog2`, `blocks2`, `points1`, `assists1`, team 5v5 context, matchup screening, a daily shortlist, a "hobby briefing" and a prospective screening audit.

The repo describes historical statistics only. **Never add predictions, odds, betting confidence or invented fields.** Missing data must stay `null` or `"unavailable"`, never `0`.

Two implementations live side by side:

| Stack | Where | Output | Status |
|---|---|---|---|
| **Legacy Python** (3.11 stdlib) | `src/`, `scripts/`, `tests/` | commits `data/*.json`, offline HTML dashboards | Still scheduled. Do not modify while the TS stack runs alongside it |
| **TypeScript** (Bun, TanStack Start, Supabase Postgres) | `apps/`, `packages/`, `supabase/` | rows in Postgres, served by the web app | Migration target; scheduled ingest gated by `MAINER_TS_INGEST_ENABLED` |

The TypeScript stack is a **port, not a redesign**: same thresholds, tiers, caps, messages, ordering, rounding and null-ness. Golden fixtures prove parity (see Testing). Cutover (retiring the Python workflows) is a separate, later task.

## Architecture & Data Flow

### TypeScript stack
```mermaid
flowchart LR
  gha[ts-ingest.yml cron] --> cli[packages/ingest CLIs]
  cli -->|PipelineContext.fetch| src[(NHL API / MoneyPuck / GitHub / daily.hockey)]
  cli -->|pure pipelines| core[packages/core]
  cli -->|repo.ts + persist.ts| pg[(Supabase Postgres)]
  web[apps/web createServerFn] --> pg
```

- `packages/core` holds all domain logic and Zod schemas with **no I/O**. Pipelines take a `PipelineContext { fetch, sleep, now, log?, annotate? }` (`packages/core/src/fetcher.ts`).
  - `pipelines/snapshot.ts` `buildSnapshot` = `src.collect.build`; `snapshotGate` = the ≥100 players / ≥28 MoneyPuck teams gate.
  - `pipelines/matchups.ts` `buildMatchupResearch` = `src.matchups.main` (pregame or `fullSlate`).
  - `pipelines/backtest.ts` `runBacktest` = `src.backtest.main` (freeze + settle).
  - `pipelines/hobby.ts` `buildHobbySlate` = `scripts/collect_hobby_slate.py` + `build_hobby_briefing.build`.
- `packages/ingest` implements the real fetcher (`src/http.ts`: legacy UA, 35 s timeout, 14 MB cap, 429 backoff, per-run URL cache, optional `GITHUB_TOKEN` for api.github.com only, every response recorded to `source_fetches` with sha256) and the CLIs:
  - `ingest:snapshot` = pipeline A up to research: collector snapshot + normalized logs → audit → pregame research (promoted as kind `pregame`).
  - `ingest:backtest` = freeze today's first pregame shortlist (insert-only) and settle earlier days from OFF/FINAL boxscores.
  - `ingest:slate` = pipeline B: full Eastern slate, prior-day history cutoff, rosters, observed lineups, assets, coaching (from `packages/ingest/data/verified_coaching_library.json`), shortlist, hobby briefing (promoted as kind `hobby`).
  - All take `--day` (default `slateDay(now)`) and `--replay <fixture dir>` (offline, frozen clock).
  - **`docs/INGESTION.md` is the ingest reference**: what each CLI reads and writes, run order (`backtest` needs that day's promoted `pregame` research), timing (snapshot/backtest before puck drop; freezes are permanent), the stdout summary and `ingest_runs`/`source_fetches`, and the scratch-database test recipe. Update it when CLI behavior, flags, tables or schedules change.
  - Production ingest runs on GitHub-hosted runners against Supabase cloud (session pooler URL in the `DATABASE_URL` secret). The local Supabase is for development and tests only; the production URL lives in a git-ignored `.env.cloud`, never in `.env` or a commit.
- `packages/db` owns the Drizzle schema (`src/schema.ts`), migrations (`drizzle/`), `repo.ts` (validated JSONB documents, promotion, archives, settlements) and `import-legacy.ts` (loads `data/*.json` history, idempotent).
- `apps/web` reads Postgres through server functions: `/` → `/slate/{Eastern day}`, `/slate/$day` (hobby briefing if stored, else pregame research, plus the latest backtest report), `/observatory` (latest publishable snapshot).

**Database rules (enforced in SQL, `packages/db/drizzle/0001_*.sql`, `0002_*.sql`):**
- RLS is enabled on every table with **no policies**, and anon/authenticated grants are revoked. Only the server's direct Postgres connection can read or write.
- `pregame_archive` and `pregame_candidates` are insert-only (triggers reject UPDATE/DELETE/TRUNCATE); candidates can only be inserted by the transaction that created their archive day. First freeze wins.
- `research_current` (one row per slate day and kind `hobby|pregame`) rejects an update whose `coverage_keys` are not a superset of the stored ones (non-degrading same-day refresh, SQLSTATE 23514 "Keeping stored research…"). Coverage keys come from `packages/core/src/hobby-coverage.ts` (port of `scripts/hobby_coverage.py`).

### Legacy Python pipelines (unchanged)
**1. Build NHL Data** (`.github/workflows/daily-data.yml`, runs daily at 13:00 UTC, on push to `src/ tests/ scripts/`, or by hand)

```mermaid
flowchart LR
  collect[src.collect] -->|data/latest.json| audit[src.audit] -->|data/audit.json| dash[src.render_dashboard]
  collect --> matchups[src.matchups] -->|data/matchups.json| backtest[src.backtest]
  backtest -->|data/backtest_results.json + pregame_archive/| rm[src.render_matchups] --> smoke[node scripts/smoke_matchups.cjs]
```

- `src.matchups.main` calls, in order: NHL score API `/v1/score/{day}` → `team_assets` (L10 form, logos) → `deployment` (boxscore TOI) → `situational_toi` (MoneyPuck 5v5/5v4) → `build` (uses `momentum` and `shortlist`) → `rolling_pressure`.
- After the run, `github-actions[bot]` commits `data/*.json` and `data/pregame_archive/` with the message `data: update NHL snapshot`. Pull before editing anything in `data/`.

**2. Hobby briefing** (`hobby-daily.yml`, cron `47 11,15,18 * * *`)
1. `python -m scripts.collect_hobby_slate` runs `src.collect --as-of <prior_day>` and `src.matchups --full-slate` as subprocesses, then `fetch_official_rosters`, `observed_lineups` and `official_slate_verify`.
2. `scripts/build_hobby_briefing.py` builds the envelope (uses `verified_coaches` and `render_matchups.render`).
3. If `vars.MAINER_HOBBY_AUTOPUBLISH == 'true'`: `scripts.push_hobby_feed --send`, then `scripts.verify_hobby_site`.

**Dead / not ported:** the ChatGPT Sites delivery (`sites/staging/briefing-api.mjs`, `push_hobby_feed`, `verify_hobby_site`, `verify_hobby_receipt`, `hobby-verify-live.yml`) belonged to the previous owner's account; Postgres replaces it. The strict "verified" path (`src.daily_readiness` → `src.briefing_feed` → `scripts/push_verified_feed.py`, `mainer-verified-briefing-v1`) is unwired; only `daily_readiness.normalized_name` was ported (`packages/core/src/names.ts`).

## Key Directories
| Path | Purpose |
|---|---|
| `apps/web/` | TanStack Start + React app (shadcn/ui, lucide-react, TanStack Query/Table); `server.ts` serves the production build under Bun |
| `packages/core/` | `@mainer/core`: ported domain logic (one file per Python module), `pipelines/`, Zod schemas (`schemas/sources.ts`, `schemas/derived.ts`), `time.ts`, `py.ts` |
| `packages/core/fixtures/` | `record.py` (recorder), `replay.ts`, recorded days `2026-12-13/` (4-game full slate) and `2026-11-20/` (no-game day) |
| `packages/db/` | `@mainer/db`: Drizzle schema, migrations (`drizzle/`), `repo.ts`, `import-legacy.ts` |
| `packages/ingest/` | `@mainer/ingest`: fetcher, normalized persistence, CLIs in `src/cli/` |
| `supabase/` | Local Supabase CLI config (`config.jsonc`; API 55321, Postgres 55322) |
| `src/` | Legacy Python package. Every module is runnable as `python -m src.<mod>` |
| `scripts/` | Legacy hobby builders, publish/verify clients, Node smoke and API tests |
| `tests/` | Legacy `unittest` suites, one per module (`test_<module>.py`) |
| `data/` | Committed legacy snapshots, mostly bot-generated. `pregame_archive/YYYY-MM-DD.json` files are immutable |
| `sites/staging/` | Dead Sites API handler and D1 migration (kept for reference) |
| `docs/INGESTION.md` | TS ingest reference: flow, tables, run order, timing, run diagnostics, testing |
| `docs/HOBBY_GO_LIVE.md` | Legacy go-live runbook and log, newest entries first |
| `dist/` | Legacy build outputs. **Do not commit it** |

## Development Commands
Run everything from the repo root.

```bash
# TypeScript stack (Bun >= 1.3; Docker for local Supabase)
bun install
cp .env.example .env                   # DATABASE_URL etc.; never commit .env
bunx supabase start                    # local Postgres on 127.0.0.1:55322
bun run db:migrate                     # Drizzle Kit migrations (packages/db is the single owner)
bun run db:import                      # load data/*.json history (idempotent)
bun run ingest:snapshot                # [--season 2026] [--as-of D] [--day D] [--replay dir]
bun run ingest:backtest                # [--day D] [--replay dir]
bun run ingest:slate                   # [--day D] [--replay dir] [--coaching-library path]
bun run ingest:slate --day 2026-12-13 --replay packages/core/fixtures/2026-12-13   # offline
bun run dev                            # web app, bun --bun vite dev on :3000
bun run build && bun run --filter web start   # production build served by Bun
bun run db:generate                    # new migration after editing packages/db/src/schema.ts

# TS checks (CI: .github/workflows/ts-ingest.yml)
bun test
bunx biome check .
bun run typecheck

# Golden fixtures (needs network for `record`; set SSL_CERT_FILE=/etc/ssl/cert.pem on python.org macOS builds)
python3 packages/core/fixtures/record.py record --day YYYY-MM-DD [--no-game]
python3 packages/core/fixtures/record.py replay --day YYYY-MM-DD   # regenerate expected/ offline

# Legacy Python pipeline (needs network; slow: 1.15s sleep per team, 0.25s per boxscore)
python -m src.collect --season 2026 --output data/latest.json      # season = start year (2026 = 2026-27)
python -m src.audit --input data/latest.json --report data/audit.json
python -m src.render_dashboard --input data/latest.json --output dist/Mainer_Special_Data_Observatory.html
python -m src.matchups --input data/latest.json --output data/matchups.json   # add --full-slate --date YYYY-MM-DD for all games
python -m src.backtest --matchups data/matchups.json --snapshot data/latest.json \
  --archive-dir data/pregame_archive --output data/backtest_results.json
python -m src.render_matchups --input data/matchups.json --output dist/Mainer_Special_Matchups.html
python -m scripts.collect_hobby_slate --output-dir dist            # --day defaults to today in America/Toronto

# Legacy checks
python -m unittest discover -s tests -v
python -m compileall -q scripts src
node scripts/test_hobby_sites.mjs
```

## Code Conventions & Common Patterns

### Shared rules (both stacks)
- **Versioned schemas.** Every artifact has a `schema_version` (`mainer-collector-v1`, `mainer-matchups-v1`, `mainer-pregame-v1`, `mainer-backtest-v1`, `mainer-hobby-briefing-v1`, `mainer-all-situations-pressure-v1`), and consumers check it on input.
- **Fail closed.** Integrity violations (duplicates, lookahead, wrong day, wrong schema) raise `ValueError` with a plain-English message. Supplemental sources fail soft by recording `{"status": "unavailable", "error": …}` in an `*_audit` dict. Schedule and identity checks fail hard.
- **No lookahead.** History is cut at the prior day (slate day excluded); player L10/L5 need exactly 10/5 real appearances, team windows that many distinct (date, game id) records, else `null`.
- **Time.** Timestamps are timezone-aware UTC (naive rejected, trailing `Z` accepted). Slate days are America/Toronto dates. Never compute a slate day in UTC.
- **Determinism.** Sort explicitly (date, id, name).
- **Naming.** Team codes are 3-letter codes through `canonical()` (aliases `TB→TBL`, `SJ→SJS`, `LA→LAK`, `ANH→ANA`, `UTAH→UTA`). Player joins use the NHL `playerId`; the provider's `source_player_id` is **not** an NHL ID.
- **Attribution.** Keep the MoneyPuck credit and non-commercial notice visible.

### TypeScript
- **One slate-day function:** `slateDay()` in `packages/core/src/time.ts`. Use `priorDay`, `seasonStartYear`, `utcIso`, `easternIso` from the same module.
- **Python numeric semantics:** use `pyRound`/`pyFixed`/`pySignedFixed`/`pyG`/`pyMean`/`sortBy` from `packages/core/src/py.ts`, never `Math.round`/`toFixed` directly in ported logic (Python rounds half-even on the exact binary value; `statistics.mean` is exact).
- **Data keys stay snake_case** (identical to the legacy JSON) so goldens compare 1:1 and `data/*.json` imports without mapping; functions are camelCase. Types come from Zod (`z.infer`) in `packages/core/src/schemas/`.
- **I/O only through `PipelineContext`.** Core never fetches, reads files or reads the clock; use `ctx.fetch(url, kind)`/`fetchJson(ctx, url, kind, schema)` (Zod-validated), `ctx.sleep` for politeness pauses, `ctx.now()`, `mapPool(…, 6, …)` for bounded concurrency. Tests and `--replay` use `replayContext`.
- **Imports:** subpaths (`@mainer/core/collect`, `@mainer/db/repo`); packages export TS source. Bun uses isolated installs: declare deps in each workspace's `package.json`.
- **DB access:** only via `packages/db` (`createDb()` uses postgres-js with `prepare: false` for the Supabase pooler). JSONB documents are validated with their Zod schema on write and read. Never import DB code into client modules; `DATABASE_URL` is server-only.
- **Migrations:** edit `packages/db/src/schema.ts`, run `bun run db:generate`; hand-written SQL goes in `bunx drizzle-kit generate --custom`. Every new table needs `.enableRLS()` and no policies. Never edit an applied migration; add a new one.
- **UI:** shadcn/ui components (`bunx --bun shadcn@latest add <name>` in `apps/web`), lucide-react icons only (NHL logos are the only images), dark theme tokens, filters in Zod-validated search params, `role="status"` banners, aria labels on icons. Render unavailable states explicitly.
- **Style:** Biome (root `biome.json`: tabs, double quotes, width 120). No `any` at boundaries; use `unknown` and narrow.

### Legacy Python
- **Standard library only** (`urllib`, `csv`, `json`, `zoneinfo`, `html.parser`, `concurrent.futures`); Node scripts use only `node:` builtins.
- **Plain dicts, no dataclasses.** Modules start with `from __future__ import annotations`.
- CLIs exit with `raise SystemExit("…")` and print a one-line JSON summary; no `logging`.
- **Dependency injection for I/O:** `download=` (`deployment.gather`, `team_assets.collect`), `getter=`, `collect_one=` (`build_current_slate_review.fetch_assets`). Don't rely on `mock.patch`.
- **Network fetches** go through `src.collect.fetch` (UA, 429 backoff, 14 MB cap); `fetch_official_rosters` has its own `urllib` call.
- **HTML embedding:** escape `<`, `>`, `&` as `\u003c`, `\u003e`, `\u0026`.
- **Style:** formatting differs between files; match the file you're editing and don't reformat.

## Important Files
- `packages/core/src/time.ts`, `py.ts`, `fetcher.ts`, `schemas/*`: shared contracts every package depends on.
- `packages/core/src/collect.ts`, `matchups.ts`, `backtest.ts`, `observed-lineups.ts`, `hobby-briefing.ts`: ports of the Python modules of the same name; keep them in lockstep with the Python until cutover.
- `packages/core/fixtures/record.py`: records raw responses at the `urlopen` layer (gzip, MoneyPuck rows trimmed to the situations/columns used) and derives `expected/*.json.gz` by replaying the **Python** pipeline offline with a frozen clock.
- `packages/db/src/schema.ts` + `drizzle/`: schema and migrations (0000 tables, 0001 integrity triggers + team seed + RLS revoke, 0002 archive candidates inside savepoints).
- `packages/db/src/repo.ts`: `saveHobbyBriefing`/`saveMatchupResearch` (promotion through the non-degrading pointer), `insertPregameArchive`, `saveSettlements`, `upsertCoachingLibrary`.
- `.github/workflows/ts-ingest.yml`: tests/Biome/typecheck on PR and push; scheduled ingest (13:00 UTC snapshot + backtest, 11:47/15:47/18:47 UTC slate) only when `MAINER_TS_INGEST_ENABLED == 'true'`; never commits data.
- `src/collect.py`: legacy snapshot entry point plus shared helpers. Exits non-zero if fewer than 28 of 32 teams succeed.
- `src/matchups.py`: by default keeps only upcoming `FUT`/`PRE` games. `--full-slate` requires `as_of == prior_day(day)`.
- `src/render_matchups.py` (~1,100 lines): legacy HTML/JS template; the React sections in `apps/web/src/components/slate/` mirror it.
- `src/backtest.py`: `freeze()` writes the pregame archive with mode `"x"`; `report()` settles results.
- `src/shortlist.py` / `packages/core/src/shortlist.ts`: at most 8 picks, 2 per game, 3 per market, 1 per player.
- `src/audit.py`: uses `assert` (vanishes under `python -O`); the TS port throws `AuditAssertionError` instead.
- `packages/ingest/data/verified_coaching_library.json`: **hand-curated** and still the source of truth for both stacks (`ingest:slate` upserts it into `coaching_reviews`). Reviews expire after 7 days.

## Runtime/Tooling Preferences
- TypeScript: Bun (runtime, package manager, `bun test`), TanStack Start + React, Drizzle + postgres-js, Zod, Biome. No deployment adapter yet; the app builds and runs under Bun locally.
- Python: CI uses **3.11** (`setup-python 3.11`) and Node **22** for the `.mjs`/`.cjs` tests.
- Live runs need internet access to `api-web.nhle.com`, `assets.nhle.com`, MoneyPuck, the GitHub contents API and daily.hockey. Unit tests must stay offline.
- Secrets and variables:
  - TS: secret `DATABASE_URL` (Supabase cloud session pooler); repo variable `MAINER_TS_INGEST_ENABLED`; optional `GITHUB_TOKEN` (CI uses the built-in token). Local values in `.env` (see `.env.example`); the production URL only in git-ignored `.env.cloud`.
  - Legacy: secrets `MAINER_SITES_BYPASS_TOKEN`, `MAINER_SITES_WRITE_TOKEN`; variables `MAINER_ALLOWED_SITE_HOST`, `MAINER_HOBBY_AUTOPUBLISH` (Sites delivery is dead).
  - Never print or commit tokens or `.env` files.

## Testing & QA

### TypeScript
- Framework: `bun:test`. Tests live in `packages/*/test/` and next to web components (`*.test.tsx`, rendered with `react-dom/server`).
  - Single file: `bun test packages/core/test/matchups.test.ts`
  - Goldens: `bun test packages/core/test/golden`
- Unit tests port the Python cases one to one (`describe("<Topic>")`, names mirroring the Python test names). Fixtures are inline builders; never use `data/*.json` as fixtures. Stubs return `Uint8Array`; unexpected URLs throw.
- **Golden parity:** `packages/core/test/golden/*.golden.test.ts` run the TS pipelines over `replayContext(fixtureDir(day))` and deep-compare with the Python goldens (after a JSON round-trip). Replay `misses` must stay empty. Documented normalization: hobby `team_asset_audit.form_ok/logos_ok` compared sorted (Python thread-completion order). When you change a ported rule, change the Python too or re-record and explain the difference.
- DB tests run only when `MAINER_DB_TEST_URL` is set (`describe.skipIf`). Archive rows are immutable, so DB tests use far-past fake days; reset local data with `bunx supabase db reset && bun run db:migrate`.
- **Never run ingest experiments against the database you keep** (pregame freezes are permanent). Create a scratch database in the local Postgres (`create database mainer_scratch`), point `DATABASE_URL`/`MAINER_DB_TEST_URL` at it, `bun run db:migrate`, run the replay/live CLIs, then drop it. Recipe in `docs/INGESTION.md`.
- Before a PR: `bun test`, `bunx biome check .`, `bun run typecheck`, and `bun run build` if you touched `apps/web`.

### Legacy Python
- Framework: stdlib `unittest` (no pytest). Single module: `python -m unittest tests.test_matchups -v`.
- Classes are `<Topic>Tests(unittest.TestCase)`; methods describe a behavior (`test_incomplete_l10_is_null`).
- Fixtures: inline builders and fixed constants; `tempfile.TemporaryDirectory()` for output; stubs return `bytes`/`io.BytesIO`.
- `scripts/test_hobby_sites.mjs` uses a `FakeD1` matching SQL substrings; update it if you change `briefing-api.mjs`.
- Before a PR touching Python: the full unittest suite, `python -m compileall -q scripts src`, `node scripts/test_hobby_sites.mjs`, and the smoke script on rendered HTML if you touched rendering.
