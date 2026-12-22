# Ingestion (TypeScript stack)

How data gets from the public sources into Postgres, how to run and test each step, and what a healthy run looks like. Architecture, database rules and code conventions are in `AGENTS.md`.

## Overview

```mermaid
flowchart LR
  subgraph sources[Public sources]
    gh[GitHub contents API<br/>fanduel-player-data CSVs]
    mp[MoneyPuck CSVs]
    nhl[NHL api-web<br/>score, schedule, boxscore, roster, logos]
    dh[daily.hockey<br/>observed lines]
  end
  lib[packages/ingest/data/verified_coaching_library.json]
  sources --> snap[ingest:snapshot] & slate[ingest:slate]
  lib --> slate
  snap -->|promoted pregame research| bt[ingest:backtest]
  bt -->|final boxscores| nhl
  snap & bt & slate --> pg[(Postgres)]
  pg --> web[apps/web]
```

There are three CLIs in `packages/ingest/src/cli/`. Each one opens one `ingest_runs` row, fetches through `packages/ingest/src/http.ts`, runs a pure pipeline from `packages/core`, and writes through `packages/db/src/repo.ts` and `packages/ingest/src/persist.ts`.

|Command|Reads|Writes|
|---|---|---|
|`bun run ingest:snapshot`|GitHub CSV listings + skater/goalie CSVs, MoneyPuck team and skater CSVs, NHL score/schedule/boxscores|`collector_snapshots`, `audit_reports`, `matchup_research` (mode `pregame`, promoted to `research_current` kind `pregame`), `skater_game_logs`, `goalie_game_logs`, `team_game_5v5`, `games`, `team_boxscore_games`, `player_boxscore_usage`, `player_situational_toi`, `player_identity`|
|`bun run ingest:backtest`|today's promoted `pregame` research and its collector snapshot from the DB; NHL boxscores for earlier archived games|`pregame_archive` + `pregame_candidates` (insert-only, first freeze wins), `settlements`, `backtest_reports`, `verified_final_games`, boxscore tables, `player_identity`|
|`bun run ingest:slate`|same sources as snapshot (history cut at the prior day), NHL rosters, daily.hockey lines, NHL logos, the coaching library file|`coaching_reviews`, `collector_snapshots`, `matchup_research` (mode `full_slate`, not promoted), `games`, `rosters`, `lineup_observations`, boxscore and situational tables, `player_identity`, `hobby_briefings` (promoted to `research_current` kind `hobby`)|

Every run also writes:
- `ingest_runs`: kind, slate day, `offline` (replay), args, the summary JSON, final status (`running` → `succeeded` | `partial` | `failed`) and the error text.
- `source_fetches`: one row per URL fetched (status, HTTP code, sha256, bytes, release/latest game date). It is written on failure too.

### Game and player ids
- Every `game_id` (and `games.id`) is a `bigint`, and so is every `nhl_player_id`, so the per-game tables join without casts. The JSON documents keep game ids as text; a value that is not a number is refused on write.
- `player_identity` maps the game-log provider's `source_player_id` to the NHL player id. Each run rebuilds it from every stored game log and boxscore, so it needs `ingest:snapshot` (the only writer of the game logs) to have run first.
  - NHL boxscores shorten given names (`Z. Werenski`), so a match is first initial + full surname, same team and date, same position group (forward, defense, goalie), one-to-one.
  - Teammates with the same initial and surname, and ids whose games point at different players, stay unmapped. An unmapped player has **no row**: use a `left join` and treat a missing `nhl_player_id` as unavailable.
- Both game-log tables store NHL team codes: the provider's `MON`, `NJ`, `TB`, `SJ`, `LA` and `ANH` are translated on ingest. Only `goalie_game_logs.row` keeps the provider's own text.
- `player_boxscore_usage` includes goalies who played (`position` `G`); the boxscore has no shifts, shots, blocks or goals for them, so those are `null`.

```sql
-- provider skaters without an NHL id
select distinct l.source_player_id, l.player from skater_game_logs l
left join player_identity i using (source_player_id) where i.nhl_player_id is null;
```

### Ordering and dependencies
- `ingest:backtest` needs a promoted `pregame` research row for the same day. Run `ingest:snapshot` first, or it fails with `No promoted pregame research stored for <day>; run ingest:snapshot first`.
- `ingest:slate` is self-contained. It builds its own prior-day snapshot and full-slate research.
- Run `bun run db:import` once on a fresh database before the first live backtest. It loads the frozen pre-cutover history from `legacy-data/` (snapshot, audit, matchups, backtest report, pregame archives, coaching library as of cutover; `--data-dir <path>` overrides). Otherwise the backtest report starts with no legacy archive days.

### Timing
- **Snapshot and backtest belong in the morning**, before the first puck drop (the schedule is 13:00 UTC = 08:00 EST / 09:00 EDT). Pregame research keeps only games still in `FUT`/`PRE` state. After the games start, `games_upcoming` is `0`, so the backtest has nothing to freeze (`new_archive: null`). Freezing is permanent: the day's first freeze wins and cannot be redone.
- **Slate** can run several times a day (11:47, 15:47 and 18:47 UTC). Each refresh replaces the stored briefing only if its coverage keys are a superset of the stored ones. Otherwise the run ends `partial` and logs `kept existing richer research: …`.

### Flags
All three CLIs take `--day YYYY-MM-DD` (an America/Toronto slate day; defaults to today in Eastern time) and `--replay <fixture dir>`. `ingest:snapshot` also takes `--season <start year>` and `--as-of <day>`. `ingest:slate` also takes `--coaching-library <path>`; the default is `packages/ingest/data/verified_coaching_library.json` (resolved from the repo root, where the `bun run` scripts execute), or the fixture's recorded copy under `--replay`.

## Environment
- `DATABASE_URL` (required). It is server-only. Bun loads `.env` automatically. Local Supabase: `postgresql://postgres:postgres@127.0.0.1:55322/postgres`.
  - Production (Supabase cloud) uses the **session pooler** URL: `postgresql://postgres.<project-ref>:<password>@aws-0-<region>.pooler.supabase.com:5432/postgres?sslmode=require`. The direct `db.<ref>.supabase.co` host is IPv6-only on the free plan, and GitHub-hosted runners have no IPv6. URL-encode special characters in the password.
  - Keep the production URL out of `.env` (which stays on local Supabase) and in a git-ignored `.env.cloud`, then pass it explicitly: `bun --env-file=.env.cloud run <script>`. `.gitignore` excludes `.env` and `.env.*` except `.env.example`.
- `GITHUB_TOKEN` (optional). It raises the GitHub contents API rate limit and is sent to `api.github.com` only.

Live runs need outbound access to `api-web.nhle.com`, `assets.nhle.com`, `moneypuck.com`, `api.github.com`/`raw.githubusercontent.com` and `daily.hockey`.

## Where ingest runs
- **Locally**, against the Supabase started by `bunx supabase start` (Docker, project `mainer-special`, Postgres on 55322, Studio on 55323). Run the commands by hand.
  - `bunx supabase status` may print another local project's URLs. Use `docker ps` to confirm the `supabase_db_mainer-special` port.
- **Production: GitHub Actions against Supabase cloud.** `.github/workflows/ts-ingest.yml` runs on the schedule above, only from the default branch, and only when the repo variable `MAINER_TS_INGEST_ENABLED` is `true`. It connects with the `DATABASE_URL` repo secret (the session pooler URL above).
  - GitHub-hosted runners cannot reach a database on `127.0.0.1`; the local Supabase is for development and tests only.
  - The job runs `bun run db:migrate` before ingesting, so merged migrations reach production on the next run.
  - Manual run: `gh workflow run ts-ingest.yml -f job=all` (or `snapshot`, `backtest`, `slate`; optional `-f day=YYYY-MM-DD`), then `gh run watch`. Dispatches queue one at a time (concurrency group `mainer-ts-ingest`).
  - Scheduled runs can start late; snapshot and backtest are scheduled early so the freeze still happens before puck drop.

### Setting up a production database
1. Create a Supabase project (East US is closest to GitHub-hosted runners). Optional hardening: turn off the Data API (nothing uses it; RLS has no policies and anon/authenticated grants are revoked) and enforce SSL.
2. Copy the session pooler URL into `.env.cloud` as `DATABASE_URL=…?sslmode=require`, then `chmod 600 .env.cloud`.
3. `bun --env-file=.env.cloud run db:migrate` and `bun --env-file=.env.cloud run db:import` (legacy history, idempotent).
4. `grep '^DATABASE_URL=' .env.cloud | cut -d= -f2- | gh secret set DATABASE_URL` and `gh variable set MAINER_TS_INGEST_ENABLED --body true`.
5. Trigger a manual run before the first puck drop and check `ingest_runs` in the Supabase SQL Editor.

Never run tests, replays or experiments against the production database: pregame freezes are permanent there too.

## Reading a run
Each CLI prints progress and diagnostics on stderr and **one JSON summary line on stdout**. Exit code is `1` only for `failed`. The same summary is stored in `ingest_runs.summary`.

|Field|Meaning|
|---|---|
|`status`|`succeeded`; `partial` (finished, but promotion refused by the non-degrading rule or the `player_identity` refresh failed); `failed` (gate, audit, missing prerequisite or crash; see stderr / `ingest_runs.error`)|
|`publishable`, `money_teams_ok`, `player_count`|snapshot gate: at least 100 players and at least 28 MoneyPuck teams|
|`audit_passed`|data-quality audit (`AuditAssertionError` → `failed`)|
|`games_upcoming`, `research_promoted`|pregame research for the day|
|`new_archive`, `resolved`, `pending`, `unverified`|backtest freeze and settlement|
|`briefing_promoted`, `quality`, `lineup_teams_missing`|hobby briefing coverage|
|`player_identity`|`mapped`; `unmatched` (played in a stored boxscore but no unambiguous match, names on stderr); `without_boxscore` (none of their games has a stored boxscore yet). If the refresh failed: `status` `unavailable` and `error`; the previous map is kept and the next run rebuilds it|
|`fetches`, `replay_misses`|URLs fetched; under `--replay`, URLs the fixture did not record (must be `0`)|

```sql
-- latest runs
select kind, slate_day, status, started_at, finished_at, error from ingest_runs order by started_at desc limit 10;
-- failed fetches of a run
select url, http_status, error from source_fetches where run_id = '<run_id>' and status <> 'ok';
-- what the web app serves for a day
select kind, coverage_keys from research_current where slate_day = '2026-12-13';
```

## Testing ingest
Pregame archive rows are immutable. **Never test against the database you keep.** Use a scratch database in the same local Postgres:

```bash
# 1. Offline: no network, no database
bun test                                   # unit + golden parity (TS output == frozen legacy baselines on recorded days)
bun test packages/core/test/golden

# 2. Scratch database
docker exec supabase_db_mainer-special psql -U postgres -c "create database mainer_scratch"
export DATABASE_URL=postgresql://postgres:postgres@127.0.0.1:55322/mainer_scratch
bun run db:migrate
MAINER_DB_TEST_URL=$DATABASE_URL bun test  # also runs the DB tests (skipped without MAINER_DB_TEST_URL)

# 3. Offline replay end to end: expect "status":"succeeded" and "replay_misses":0
bun run ingest:snapshot --day 2026-12-13 --replay packages/core/fixtures/2026-12-13
bun run ingest:backtest --day 2026-12-13 --replay packages/core/fixtures/2026-12-13
bun run ingest:slate    --day 2026-12-13 --replay packages/core/fixtures/2026-12-13
bun run ingest:slate    --day 2026-11-20 --replay packages/core/fixtures/2026-11-20   # no-game day

# 4. Live (network): about 40 s snapshot, a few seconds backtest, 1–2 min slate
bun run ingest:snapshot && bun run ingest:backtest && bun run ingest:slate

# Clean up
unset DATABASE_URL MAINER_DB_TEST_URL
docker exec supabase_db_mainer-special psql -U postgres -c "drop database mainer_scratch"
```

The `2026-11-20` fixture records only the NHL score response, so only `ingest:slate` replays it. `snapshot` and `backtest` fail there with `fixture not recorded`, which is expected.

To reset the main local database instead: `bunx supabase db reset && bun run db:migrate && bun run db:import`.

## Fixtures
`packages/core/fixtures/<day>/` holds `manifest.json` (URL → recorded response), `responses/*.gz`, `inputs/` (for example, the coaching library as recorded) and `expected/*.json.gz` (the legacy Python pipeline's output over the same bytes, corrected for the `MON→MTL` and `NJ→NJD` team aliases it lacked). The two recorded days (`2026-12-13`, `2026-11-20`) are **frozen parity baselines**: the recorder replayed the Python pipeline, which was removed at cutover, so no new day can be recorded. Under replay the clock is frozen at `recorded_at_utc` and politeness sleeps are skipped.
