# Repository Guidelines

## Project Overview
Mainer Special is a personal-research NHL data pipeline. It collects public NHL, MoneyPuck and GitHub-hosted game-log data, then produces date-scoped research: player L5/L10 history for the markets `sog2`, `blocks2`, `points1`, `assists1`, team 5v5 context, matchup screening, a daily shortlist, a "hobby briefing" and a prospective screening audit.

The repo describes historical statistics only. **Never add predictions, odds, betting confidence or invented fields.** Missing data must stay `null` or `"unavailable"`, never `0`.

It is a single TypeScript stack (Bun, TanStack Start, Supabase Postgres) in `apps/`, `packages/` and `supabase/`. It was ported from a legacy Python pipeline, which has been removed; the port kept the same thresholds, tiers, caps, messages, ordering, rounding and null-ness, and the frozen golden fixtures still pin that behavior (see Testing).

- **Production:** `.github/workflows/ts-ingest.yml` runs the ingest CLIs on GitHub-hosted runners against a Supabase cloud database (session pooler URL in the `DATABASE_URL` secret), gated by the repo variable `MAINER_TS_INGEST_ENABLED`.
- **Development and tests:** the local Supabase (`bunx supabase start`). The production URL lives only in a git-ignored `.env.cloud`, never in `.env` or a commit.

## Architecture & Data Flow
```mermaid
flowchart LR
  gha[ts-ingest.yml cron] --> cli[packages/ingest CLIs]
  cli -->|PipelineContext.fetch| src[(NHL API / MoneyPuck / GitHub / daily.hockey)]
  cli -->|pure pipelines| core[packages/core]
  cli -->|repo.ts + persist.ts| pg[(Supabase Postgres)]
  web[apps/web createServerFn] --> pg
```

- `packages/core` holds all domain logic and Zod schemas with **no I/O**. Pipelines take a `PipelineContext { fetch, sleep, now, log?, annotate? }` (`packages/core/src/fetcher.ts`).
  - `pipelines/snapshot.ts` `buildSnapshot` (collector snapshot); `snapshotGate` = the ≥100 players / ≥28 MoneyPuck teams gate.
  - `pipelines/matchups.ts` `buildMatchupResearch` (pregame or `fullSlate`).
  - `pipelines/backtest.ts` `runBacktest` (freeze + settle).
  - `pipelines/hobby.ts` `buildHobbySlate` (full-slate research + hobby briefing).
- `packages/ingest` implements the real fetcher (`src/http.ts`: legacy UA, 35 s timeout, 14 MB cap, 429 backoff, per-run URL cache, optional `GITHUB_TOKEN` for api.github.com only, every response recorded to `source_fetches` with sha256) and the CLIs:
  - `ingest:snapshot` = pipeline A up to research: collector snapshot + normalized logs → audit → pregame research (promoted as kind `pregame`).
  - `ingest:backtest` = freeze today's first pregame shortlist (insert-only) and settle earlier days from OFF/FINAL boxscores.
  - `ingest:slate` = pipeline B: full Eastern slate, prior-day history cutoff, rosters, observed lineups, assets, coaching (from `packages/ingest/data/verified_coaching_library.json`), shortlist, hobby briefing (promoted as kind `hobby`).
  - All take `--day` (default `slateDay(now)`) and `--replay <fixture dir>` (offline, frozen clock).
  - **`docs/INGESTION.md` is the ingest reference**: what each CLI reads and writes, run order (`backtest` needs that day's promoted `pregame` research), timing (snapshot/backtest before puck drop; freezes are permanent), the stdout summary and `ingest_runs`/`source_fetches`, and the scratch-database test recipe. Update it when CLI behavior, flags, tables or schedules change.
- `packages/db` owns the Drizzle schema (`src/schema.ts`), migrations (`drizzle/`), `repo.ts` (validated JSONB documents, promotion, archives, settlements) and `import-legacy.ts` (`db:import`: loads the frozen pre-cutover history from `legacy-data/`, idempotent).
- `apps/web` reads Postgres through server functions: `/` → `/slate/{Eastern day}`, `/slate/$day` (games and matchups: hobby briefing if stored, else pregame research), `/leads/$day` (that day's shortlist), `/track-record/$day` (latest backtest report through that day), `/leads` and `/track-record` → today's, `/observatory` (latest publishable snapshot).

**Database rules (enforced in SQL, `packages/db/drizzle/0001_*.sql`, `0002_*.sql`):**
- RLS is enabled on every table with **no policies**, and anon/authenticated grants are revoked. Only the server's direct Postgres connection can read or write.
- `pregame_archive` and `pregame_candidates` are insert-only (triggers reject UPDATE/DELETE/TRUNCATE); candidates can only be inserted by the transaction that created their archive day. First freeze wins.
- `research_current` (one row per slate day and kind `hobby|pregame`) rejects an update whose `coverage_keys` are not a superset of the stored ones (non-degrading same-day refresh, SQLSTATE 23514 "Keeping stored research…"). Coverage keys come from `packages/core/src/hobby-coverage.ts`.

**Not ported (and removed):** the ChatGPT Sites delivery and the unwired strict "verified" briefing path (`mainer-verified-briefing-v1`). Postgres plus `apps/web` replace them; only `normalized_name` survives (`packages/core/src/names.ts`).

## Key Directories
| Path | Purpose |
|---|---|
| `apps/web/` | TanStack Start + React app (shadcn/ui, lucide-react, TanStack Query/Table); `server.ts` serves the production build under Bun |
| `packages/core/` | `@mainer/core`: domain logic (one file per legacy module), `pipelines/`, Zod schemas (`schemas/sources.ts`, `schemas/derived.ts`), `time.ts`, `py.ts` |
| `packages/core/fixtures/` | `replay.ts` and the frozen recorded days `2026-12-13/` (4-game full slate) and `2026-11-20/` (no-game day) |
| `packages/db/` | `@mainer/db`: Drizzle schema, migrations (`drizzle/`), `repo.ts`, `import-legacy.ts` |
| `packages/ingest/` | `@mainer/ingest`: fetcher, normalized persistence, CLIs in `src/cli/` |
| `packages/ingest/data/` | `verified_coaching_library.json`, hand-curated (excluded from Biome so edits stay as written) |
| `legacy-data/` | Frozen copy of the legacy pipeline's committed `data/` history, read only by `db:import`. **Never write to it** |
| `supabase/` | Local Supabase CLI config (`config.jsonc`; API 55321, Postgres 55322) |
| `docs/INGESTION.md` | Ingest reference: flow, tables, run order, timing, run diagnostics, testing |

## Development Commands
Run everything from the repo root (CLI default paths such as the coaching library resolve from there).

```bash
# Bun >= 1.3; Docker for local Supabase
bun install
cp .env.example .env                   # DATABASE_URL etc.; never commit .env
bunx supabase start                    # local Postgres on 127.0.0.1:55322
bun run db:migrate                     # Drizzle Kit migrations (packages/db is the single owner)
bun run db:import                      # load legacy-data/ history (idempotent; --data-dir overrides)
bun run ingest:snapshot                # [--season 2026] [--as-of D] [--day D] [--replay dir]
bun run ingest:backtest                # [--day D] [--replay dir]
bun run ingest:slate                   # [--day D] [--replay dir] [--coaching-library path]
bun run ingest:slate --day 2026-12-13 --replay packages/core/fixtures/2026-12-13   # offline
bun run dev                            # web app, bun --bun vite dev on :3000
bun run build && bun run --filter web start   # production build served by Bun
bun run db:generate                    # new migration after editing packages/db/src/schema.ts

# Checks (CI: .github/workflows/ts-ingest.yml)
bun test
bunx biome check .
bun run typecheck
```

## Code Conventions & Common Patterns
- **Versioned schemas.** Every artifact has a `schema_version` (`mainer-collector-v1`, `mainer-matchups-v1`, `mainer-pregame-v1`, `mainer-backtest-v1`, `mainer-hobby-briefing-v1`, `mainer-all-situations-pressure-v1`), and consumers check it on input.
- **Fail closed.** Integrity violations (duplicates, lookahead, wrong day, wrong schema) throw `ValueError` with a plain-English message. Supplemental sources fail soft by recording `{"status": "unavailable", "error": …}` in an `*_audit` dict. Schedule and identity checks fail hard.
- **No lookahead.** History is cut at the prior day (slate day excluded); player L10/L5 need exactly 10/5 real appearances, team windows that many distinct (date, game id) records, else `null`.
- **Time.** Timestamps are timezone-aware UTC (naive rejected, trailing `Z` accepted). Slate days are America/Toronto dates. Never compute a slate day in UTC. **One slate-day function:** `slateDay()` in `packages/core/src/time.ts`; use `priorDay`, `seasonStartYear`, `utcIso`, `easternIso` from the same module.
- **Determinism.** Sort explicitly (date, id, name).
- **Naming.** Team codes are 3-letter codes through `canonical()` (aliases `TB→TBL`, `SJ→SJS`, `LA→LAK`, `ANH→ANA`, `UTAH→UTA`, `MON→MTL`, `NJ→NJD`). Player joins use the NHL `playerId`; the provider's `source_player_id` is **not** an NHL ID (`player_identity` maps the ones that match unambiguously; the rest have no row, never a guess). Game ids are `bigint` in every table and text in the JSON documents.
- **Attribution.** Keep the MoneyPuck credit and non-commercial notice visible.
- **Python numeric semantics:** use `pyRound`/`pyFixed`/`pySignedFixed`/`pyG`/`pyMean`/`sortBy` from `packages/core/src/py.ts`, never `Math.round`/`toFixed` directly in domain logic (the goldens round half-even on the exact binary value; `statistics.mean` is exact).
- **Data keys stay snake_case** (identical to the legacy JSON) so goldens compare 1:1 and `legacy-data/` imports without mapping; functions are camelCase. Types come from Zod (`z.infer`) in `packages/core/src/schemas/`.
- **I/O only through `PipelineContext`.** Core never fetches, reads files or reads the clock; use `ctx.fetch(url, kind)`/`fetchJson(ctx, url, kind, schema)` (Zod-validated), `ctx.sleep` for politeness pauses, `ctx.now()`, `mapPool(…, 6, …)` for bounded concurrency. Tests and `--replay` use `replayContext`.
- **Imports:** subpaths (`@mainer/core/collect`, `@mainer/db/repo`); packages export TS source. Bun uses isolated installs: declare deps in each workspace's `package.json`.
- **DB access:** only via `packages/db` (`createDb()` uses postgres-js with `prepare: false` for the Supabase pooler). JSONB documents are validated with their Zod schema on write and read. Never import DB code into client modules; `DATABASE_URL` is server-only.
- **Migrations:** edit `packages/db/src/schema.ts`, run `bun run db:generate`; hand-written SQL goes in `bunx drizzle-kit generate --custom`. Every new table needs `.enableRLS()` and no policies. Never edit an applied migration; add a new one.
- **UI:** shadcn/ui components (`bunx --bun shadcn@latest add <name>` in `apps/web`), lucide-react icons only (NHL logos are the only images), dark theme tokens, filters in Zod-validated search params, `role="status"` banners, aria labels on icons. Render unavailable states explicitly.
- **Style:** Biome (root `biome.json`: tabs, double quotes, width 120). No `any` at boundaries; use `unknown` and narrow. Comments saying "port of src/x.py" are provenance for the removed legacy code; keep them.

## Important Files
- `packages/core/src/time.ts`, `py.ts`, `fetcher.ts`, `schemas/*`: shared contracts every package depends on.
- `packages/core/src/collect.ts`, `matchups.ts`, `backtest.ts`, `observed-lineups.ts`, `hobby-briefing.ts`: the pipeline building blocks; golden-pinned.
- `packages/core/src/shortlist.ts`: at most 8 picks, 2 per game, 3 per market, 1 per player.
- `packages/core/src/audit.ts`: throws `AuditAssertionError` on a failed data-quality audit.
- `packages/db/src/schema.ts` + `drizzle/`: schema and migrations (0000 tables, 0001 integrity triggers + team seed + RLS revoke, 0002 archive candidates inside savepoints).
- `packages/db/src/repo.ts`: `saveHobbyBriefing`/`saveMatchupResearch` (promotion through the non-degrading pointer), `insertPregameArchive`, `saveSettlements`, `upsertCoachingLibrary`.
- `.github/workflows/ts-ingest.yml`: tests/Biome/typecheck on PR and push; scheduled ingest (13:00 UTC snapshot + backtest, 11:47/15:47/18:47 UTC slate) only when `MAINER_TS_INGEST_ENABLED == 'true'`; never commits data. It is the production pipeline.
- `packages/ingest/data/verified_coaching_library.json`: **hand-curated** source of truth for coaching (`ingest:slate` upserts it into `coaching_reviews`, keyed by team and review date). Reviews expire after 7 days.

## Operations
- GitHub scheduled workflows run only from the default branch, can start late, and have been skipped outright. A successful manual dispatch does not prove the schedule; check `gh run list --workflow ts-ingest.yml --event schedule`.
- If the 13:00 UTC run is missing, dispatch `-f job=all` by hand before the first puck drop; after puck drop there is nothing left to freeze for that day.

## Runtime/Tooling Preferences
- Bun (runtime, package manager, `bun test`), TanStack Start + React, Drizzle + postgres-js, Zod, Biome. No deployment adapter yet; the app builds and runs under Bun locally.
- Live runs need internet access to `api-web.nhle.com`, `assets.nhle.com`, MoneyPuck, the GitHub contents API and daily.hockey. Unit tests must stay offline.
- Secrets and variables: secret `DATABASE_URL` (Supabase cloud session pooler); repo variable `MAINER_TS_INGEST_ENABLED`; optional `GITHUB_TOKEN` (CI uses the built-in token). Local values in `.env` (see `.env.example`); the production URL only in git-ignored `.env.cloud`. Never print or commit tokens or `.env` files.

## Testing & QA
- Framework: `bun:test`. Tests live in `packages/*/test/` and next to web components (`*.test.tsx`, rendered with `react-dom/server`).
  - Single file: `bun test packages/core/test/matchups.test.ts`
  - Goldens: `bun test packages/core/test/golden`
- Unit tests were ported one to one from the legacy Python suites (`describe("<Topic>")`, names mirroring the old test names). Fixtures are inline builders; never use `legacy-data/` as fixtures. Stubs return `Uint8Array`; unexpected URLs throw.
- **Golden parity (frozen baselines):** `packages/core/test/golden/*.golden.test.ts` run the TS pipelines over `replayContext(fixtureDir(day))` and deep-compare with `expected/*.json.gz`, the legacy Python pipeline's output recorded over the same bytes before cutover, corrected once since: the Python code lacked the `MON→MTL` and `NJ→NJD` aliases. Replay `misses` must stay empty. The recorder needed the Python pipeline and was removed, so these fixtures cannot be re-recorded; treat them as frozen. A deliberate rule change that breaks a golden must update the affected `expected/` file and explain the difference in the PR. Documented normalization: hobby `team_asset_audit.form_ok/logos_ok` compared sorted (thread-completion order in the recording).
- DB tests run only when `MAINER_DB_TEST_URL` is set (`describe.skipIf`). Archive rows are immutable, so DB tests use far-past fake days; reset local data with `bunx supabase db reset && bun run db:migrate`.
- **Never run ingest experiments against the database you keep** (pregame freezes are permanent), and never against production. Create a scratch database in the local Postgres (`create database mainer_scratch`), point `DATABASE_URL`/`MAINER_DB_TEST_URL` at it, `bun run db:migrate`, run the replay/live CLIs, then drop it. Recipe in `docs/INGESTION.md`.
- Before a PR: `bun test`, `bunx biome check .`, `bun run typecheck`, and `bun run build` if you touched `apps/web`.
