# Mainer Special — NHL research data

A personal-research NHL data pipeline: Bun ingest CLIs collect public NHL, MoneyPuck and GitHub-hosted game-log data into Supabase Postgres, and a TanStack Start web app serves the date-scoped research (matchup screening, daily shortlist, hobby briefing, prospective screening audit). **No sportsbook recommendations are produced by this repository.**

## Sources

- Skater and goalie game logs: [xtheredshirtx/fanduel-player-data](https://github.com/xtheredshirtx/fanduel-player-data/tree/main/NHL/csv). Discover filenames from the GitHub directory listing; never guess the release date.
- Team 5v5 records: [MoneyPuck](https://moneypuck.com/data.htm), `/moneypuck/playerData/teamGameByGame/{season}/regular/{team}.csv`.
- NHL `api-web.nhle.com` (schedule, scores, boxscores, rosters, logos) and daily.hockey (observed lines).

**Attribution:** MoneyPuck.com data is used under its stated noncommercial data terms. This repository is intended for personal research, not commercial redistribution.

## Data-quality rules

- Keep source URLs, retrieval timestamps, and latest observed game dates (`source_fetches` records every response with its sha256).
- Player L10 requires ten actual game appearances; missing history yields null.
- Individual points = goals + assists; fantasy points are not hockey points.
- Team L5/L10 requires that all corresponding game records are available and date/ID-distinct.
- MoneyPuck team metrics are 5v5 only; no invented goalie, lineup, odds, or betting-confidence fields.
- A partial source failure is visible in the audit and should not be misrepresented as a complete slate.
- These are **historical statistics**, not predicted hit probabilities or positive expected value.

## Where it runs

- **Production:** `.github/workflows/ts-ingest.yml` runs on GitHub-hosted runners against a Supabase cloud database (session pooler URL in the `DATABASE_URL` secret): snapshot + backtest at 13:00 UTC, hobby slate at 11:47, 15:47 and 18:47 UTC. Ingest runs only when the repository variable `MAINER_TS_INGEST_ENABLED` is `true`; the workflow never commits data. Scheduled runs can start late; a manual dispatch (`gh workflow run ts-ingest.yml -f job=all`) does not prove the schedule.
- **Development and tests:** the local Supabase. Never run tests, replays or experiments against production; pregame freezes are permanent.

See **`docs/INGESTION.md`** for the ingest flow, run order and timing, reading run results, and testing against a scratch database.

| Path | Purpose |
|---|---|
| `apps/web` | TanStack Start + React app: `/slate/$day` (matchup screen / hobby briefing), `/leads/$day`, `/track-record/$day` and `/observatory` |
| `packages/core` | Pure domain logic, Zod schemas, frozen golden fixtures |
| `packages/db` | Drizzle schema, migrations (RLS on every table, no policies), legacy importer |
| `packages/ingest` | Real source fetchers, the `ingest:*` CLIs and the hand-curated coaching library (`data/`) |
| `legacy-data` | Frozen history from the retired Python pipeline, loaded once by `db:import` |
| `supabase` | Local Supabase config (ports 55321 API, 55322 Postgres) |

```bash
bun install                      # Bun >= 1.3; workspaces
cp .env.example .env             # DATABASE_URL etc.; never commit .env
bunx supabase start              # needs Docker; local Postgres on 127.0.0.1:55322
bun run db:migrate               # Drizzle Kit migrations (single owner: packages/db)
bun run db:import                # load legacy-data/ history (idempotent)

bun run ingest:snapshot          # pipeline A: collector snapshot, audit, pregame research for today's Eastern slate
bun run ingest:backtest          # freeze today's first pregame shortlist, settle earlier days
bun run ingest:slate             # pipeline B: full Eastern slate hobby briefing
bun run ingest:slate --day 2026-12-13 --replay packages/core/fixtures/2026-12-13   # offline, recorded sources

bun run dev                      # web app under Bun on http://localhost:3000
bun run build && bun run --filter web start   # production build served by Bun

bun test                         # unit + golden parity tests (offline)
bunx biome check . && bun run typecheck
```

Golden fixtures (`packages/core/fixtures/2026-12-13/`, `2026-11-20/`) hold raw source responses and the legacy Python pipeline's output over exactly those bytes. They are frozen parity baselines: the recorder depended on the removed Python code, so they cannot be re-recorded.
