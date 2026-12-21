# Mainer Special — NHL data collector

A minimal, on-demand NHL data pipeline. **No sportsbook recommendations are produced by this repository.**

## First run

1. Open **Actions → Build NHL Data → Run workflow**.
2. Leave the season at `2026` (2026–27), and run.
3. Inspect the job logs, especially **Audit freshness, tactical metrics and coverage**.
4. Download the **mainer-dashboard-offline** workflow artifact and unzip it. Open `Mainer_Special_Data_Observatory.html` for all-team/player historical stats, or `Mainer_Special_Matchups.html` for **today's upcoming games (Eastern Time)** and matchup-specific player screening. Both work offline and contain no login tokens.
5. The workflow commits `data/latest.json`, `data/audit.json`, and `data/matchups.json` to the private default branch after validation.

The workflow now runs **daily at 13:00 UTC** (8 AM EST / 9 AM EDT in Toronto), on demand, and when collector/workflow code changes. GitHub Actions schedules can run late; each snapshot includes its actual collection time. Data-only commits do not retrigger the workflow.

## Sources

- Skater and goalie game logs: [xtheredshirtx/fanduel-player-data](https://github.com/xtheredshirtx/fanduel-player-data/tree/main/NHL/csv). Discover filenames from the GitHub directory listing; never guess the release date.
- Team 5v5 records: [MoneyPuck](https://moneypuck.com/data.htm), `/moneypuck/playerData/teamGameByGame/{season}/regular/{team}.csv`.

**Attribution:** MoneyPuck.com data is used under its stated noncommercial data terms. This repository is intended for personal research, not commercial redistribution.

## Data-quality rules

- Keep source URLs, retrieval timestamps, and latest observed game dates.
- Player L10 requires ten actual game appearances; missing history yields null.
- Individual points = goals + assists; fantasy points are not hockey points.
- Team L5/L10 requires that all corresponding game records are available and date/ID-distinct.
- MoneyPuck team metrics are 5v5 only; no invented goalie, lineup, odds, or betting-confidence fields.
- A partial source failure is visible in the `audit` section and should not be misrepresented as a complete slate.
- An additional independent audit checks the availability of all 5v5 event-rate columns, per-team L5/L10 game IDs, and snapshot freshness before dashboard publication.
- Because the repository is private, a public static site cannot simply fetch `data/latest.json`; the workflow creates a self-contained downloadable dashboard instead.
- These are **historical statistics**, not predicted hit probabilities or positive expected value.

## Run locally

```bash
python -m src.collect --season 2026 --output data/latest.json
python -m src.audit --input data/latest.json --report data/audit.json
python -m src.render_dashboard --input data/latest.json --output dist/Mainer_Special_Data_Observatory.html
python -m src.matchups --input data/latest.json --output data/matchups.json
python -m src.render_matchups --input data/matchups.json --output dist/Mainer_Special_Matchups.html
python -m unittest discover -s tests -v
```

Python 3.11+ standard library only. Internet access is required for production collection. Source schemas may change; parsing is intentionally conservative.

## Next milestone

The pipeline now passes structural audits across all 32 teams and produces a standalone tactical-data dashboard. The daily NHL schedule is now joined by **Eastern-date and future game state**, with opponent/own-team 5v5 context and observed skater hit logs. The next step is to verify **line combinations, PP deployment, starting goalies, injuries and sportsbook markets** before attempting any actionable betting recommendations. Historical hit rates must not be interpreted as future betting probabilities. Verify the NHL/MoneyPuck game-by-game metrics independently before relying on them for wagering decisions.

## TypeScript stack (migration in progress, runs alongside the Python pipeline)

A Bun + TanStack Start rebuild lives next to the Python code and writes to Supabase Postgres instead of committing JSON. The Python pipeline, `data/` and the existing workflows are unchanged. Every active Python module is ported with golden parity tests against recorded sources; the ChatGPT Sites delivery and the unwired strict-verified path are not ported. Scheduled ingest (`.github/workflows/ts-ingest.yml`) runs only when the repository variable `MAINER_TS_INGEST_ENABLED` is `true` and needs the `DATABASE_URL` secret; production uses a Supabase cloud database through its session pooler, and the local Supabase is for development. See **`docs/INGESTION.md`** for the ingest flow, run order and timing, reading run results, and testing against a scratch database; see `AGENTS.md` for architecture, database rules and conventions.

| Path | Purpose |
|---|---|
| `apps/web` | TanStack Start + React app: `/slate/$day` (matchup screen / hobby briefing) and `/observatory` |
| `packages/core` | Pure domain logic ported from `src/` and `scripts/`, Zod schemas, golden fixtures |
| `packages/db` | Drizzle schema, migrations (RLS on every table, no policies), legacy importer |
| `packages/ingest` | Real source fetchers and the `ingest:*` CLIs run by `.github/workflows/ts-ingest.yml` |
| `supabase` | Local Supabase config (ports 55321 API, 55322 Postgres) |

```bash
bun install                      # Bun >= 1.3; workspaces
cp .env.example .env             # DATABASE_URL etc.; never commit .env
bunx supabase start              # needs Docker; local Postgres on 127.0.0.1:55322
bun run db:migrate               # Drizzle Kit migrations (single owner: packages/db)
bun run db:import                # load data/*.json history (idempotent)

bun run ingest:snapshot          # pipeline A: collector snapshot, audit, pregame research for today's Eastern slate
bun run ingest:backtest          # freeze today's first pregame shortlist, settle earlier days
bun run ingest:slate             # pipeline B: full Eastern slate hobby briefing
bun run ingest:slate --day 2026-12-13 --replay packages/core/fixtures/2026-12-13   # offline, recorded sources

bun run dev                      # web app under Bun on http://localhost:3000
bun run build && bun run --filter web start   # production build served by Bun

bun test                         # unit + golden parity tests (offline)
bunx biome check . && bun run typecheck
```

Golden fixtures: `python3 packages/core/fixtures/record.py record --day YYYY-MM-DD` records raw source responses for a slate day and derives the expected outputs by replaying the **Python** pipeline offline over exactly those bytes; `bun test` checks the TypeScript pipeline against them. Set `SSL_CERT_FILE=/etc/ssl/cert.pem` if the python.org interpreter on macOS cannot verify certificates.
