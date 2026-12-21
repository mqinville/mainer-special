/**
 * Normalized Postgres schema with provenance. Every table has RLS enabled and
 * no policies: Supabase's anon/authenticated PostgREST roles can read or write
 * nothing; only the server's direct Postgres connection (table owner) can.
 *
 * Derived per-day documents (collector snapshot, matchup research, hobby
 * briefing, audit, backtest) are stored as Zod-validated JSONB with their
 * schema_version, next to typed summary columns used for selection.
 */
import { sql } from "drizzle-orm";
import {
	bigint,
	bigserial,
	boolean,
	char,
	date,
	doublePrecision,
	index,
	integer,
	jsonb,
	pgEnum,
	pgTable,
	primaryKey,
	smallint,
	text,
	timestamp,
	uniqueIndex,
	uuid,
} from "drizzle-orm/pg-core";

const tstz = (name: string) => timestamp(name, { withTimezone: true, mode: "string" });
const day = (name: string) => date(name, { mode: "string" });

export const sourceKind = pgEnum("source_kind", [
	"github_contents",
	"fanduel_skaters_csv",
	"fanduel_goalies_csv",
	"moneypuck_team_csv",
	"moneypuck_skater_csv",
	"nhl_score",
	"nhl_club_schedule",
	"nhl_boxscore",
	"nhl_roster",
	"nhl_logo",
	"daily_hockey_game",
	"daily_hockey_team_lines",
	"legacy_import",
]);
export const fetchStatus = pgEnum("fetch_status", ["ok", "http_error", "network_error", "invalid"]);
export const runKind = pgEnum("run_kind", ["snapshot", "slate", "backtest", "import"]);
export const runStatus = pgEnum("run_status", ["running", "succeeded", "partial", "failed"]);
export const researchMode = pgEnum("research_mode", ["pregame", "full_slate"]);
export const settlementStatus = pgEnum("settlement_status", ["hit", "miss", "unverified", "pending"]);

/** One CLI execution (ingest or legacy import). */
export const ingestRuns = pgTable("ingest_runs", {
	id: uuid("id").primaryKey().defaultRandom(),
	kind: runKind("kind").notNull(),
	status: runStatus("status").notNull().default("running"),
	slateDay: day("slate_day"),
	startedAt: tstz("started_at").notNull().defaultNow(),
	finishedAt: tstz("finished_at"),
	offline: boolean("offline").notNull().default(false),
	args: jsonb("args").notNull().default({}),
	summary: jsonb("summary"),
	error: text("error"),
}).enableRLS();

/** Every source response (or failure), with provenance. */
export const sourceFetches = pgTable(
	"source_fetches",
	{
		id: bigserial("id", { mode: "number" }).primaryKey(),
		runId: uuid("run_id").references(() => ingestRuns.id),
		url: text("url").notNull(),
		sourceKind: sourceKind("source_kind").notNull(),
		retrievedAt: tstz("retrieved_at").notNull(),
		httpStatus: integer("http_status"),
		status: fetchStatus("status").notNull(),
		sha256: text("sha256"),
		bytes: integer("bytes"),
		releaseDate: day("release_date"),
		latestGameDate: day("latest_game_date"),
		error: text("error"),
	},
	(t) => [index("source_fetches_run_idx").on(t.runId), index("source_fetches_url_idx").on(t.url, t.retrievedAt)],
).enableRLS();

export const teams = pgTable("teams", {
	code: char("code", { length: 3 }).primaryKey(),
	dailyHockeySlug: text("daily_hockey_slug").notNull(),
}).enableRLS();

export const games = pgTable(
	"games",
	{
		id: bigint("id", { mode: "number" }).primaryKey(),
		slateDay: day("slate_day").notNull(),
		startUtc: tstz("start_utc").notNull(),
		awayTeam: char("away_team", { length: 3 })
			.notNull()
			.references(() => teams.code),
		homeTeam: char("home_team", { length: 3 })
			.notNull()
			.references(() => teams.code),
		state: text("state").notNull(),
		venue: text("venue"),
		lastSeenAt: tstz("last_seen_at").notNull(),
		sourceFetchId: bigint("source_fetch_id", { mode: "number" }).references(() => sourceFetches.id),
	},
	(t) => [index("games_slate_day_idx").on(t.slateDay)],
).enableRLS();

/** fanduel-player-data skater logs, keyed by the provider's ID (NOT an NHL player ID). */
export const skaterGameLogs = pgTable(
	"skater_game_logs",
	{
		sourcePlayerId: text("source_player_id").notNull(),
		gameDate: day("game_date").notNull(),
		team: char("team", { length: 3 }).notNull(),
		opponent: text("opponent").notNull(),
		season: text("season").notNull(),
		player: text("player").notNull(),
		position: text("position").notNull(),
		goals: smallint("goals").notNull(),
		assists: smallint("assists").notNull(),
		points: smallint("points").notNull(),
		shots: smallint("shots").notNull(),
		blocks: smallint("blocks").notNull(),
		sourceFetchId: bigint("source_fetch_id", { mode: "number" }).references(() => sourceFetches.id),
		releaseDate: day("release_date"),
	},
	(t) => [
		primaryKey({ columns: [t.sourcePlayerId, t.gameDate, t.team] }),
		index("skater_game_logs_team_idx").on(t.team, t.gameDate),
	],
).enableRLS();

export const goalieGameLogs = pgTable(
	"goalie_game_logs",
	{
		sourcePlayerId: text("source_player_id").notNull(),
		gameDate: day("game_date").notNull(),
		team: text("team").notNull(),
		opponent: text("opponent"),
		season: text("season"),
		player: text("player"),
		/** The provider row, verbatim (strings), as the collector passes it through. */
		row: jsonb("row").notNull(),
		sourceFetchId: bigint("source_fetch_id", { mode: "number" }).references(() => sourceFetches.id),
		releaseDate: day("release_date"),
	},
	(t) => [primaryKey({ columns: [t.sourcePlayerId, t.gameDate, t.team] })],
).enableRLS();

/** MoneyPuck team 5v5 game rows (situation = 5on5 only). */
export const teamGame5v5 = pgTable(
	"team_game_5v5",
	{
		team: char("team", { length: 3 }).notNull(),
		gameId: bigint("game_id", { mode: "number" }).notNull(),
		gameDate: day("game_date").notNull(),
		season: text("season"),
		iceTimeSeconds: doublePrecision("ice_time_seconds").notNull(),
		xGoalsFor: doublePrecision("x_goals_for"),
		xGoalsAgainst: doublePrecision("x_goals_against"),
		shotAttemptsFor: doublePrecision("shot_attempts_for"),
		shotAttemptsAgainst: doublePrecision("shot_attempts_against"),
		unblockedShotAttemptsFor: doublePrecision("unblocked_shot_attempts_for"),
		unblockedShotAttemptsAgainst: doublePrecision("unblocked_shot_attempts_against"),
		highDangerShotsFor: doublePrecision("high_danger_shots_for"),
		highDangerShotsAgainst: doublePrecision("high_danger_shots_against"),
		sourceFetchId: bigint("source_fetch_id", { mode: "number" }).references(() => sourceFetches.id),
	},
	(t) => [primaryKey({ columns: [t.team, t.gameId] }), index("team_game_5v5_date_idx").on(t.team, t.gameDate)],
).enableRLS();

/** Official NHL boxscore team totals; `reconciled` = skater SOG sums equal official team SOG. */
export const teamBoxscoreGames = pgTable("team_boxscore_games", {
	gameId: bigint("game_id", { mode: "number" }).primaryKey(),
	gameDate: day("game_date"),
	gameType: smallint("game_type"),
	state: text("state").notNull(),
	awayTeam: text("away_team").notNull(),
	homeTeam: text("home_team").notNull(),
	awaySog: smallint("away_sog"),
	homeSog: smallint("home_sog"),
	reconciled: boolean("reconciled").notNull(),
	totals: jsonb("totals"),
	sourceFetchId: bigint("source_fetch_id", { mode: "number" }).references(() => sourceFetches.id),
}).enableRLS();

/**
 * Per-player boxscore usage (all-situations TOI/shifts/shots), keyed by official NHL player ID.
 * Position is F, D or G; the boxscore has no shifts/shots/blocks/goals for goalies, so those stay null.
 */
export const playerBoxscoreUsage = pgTable(
	"player_boxscore_usage",
	{
		gameId: bigint("game_id", { mode: "number" }).notNull(),
		nhlPlayerId: bigint("nhl_player_id", { mode: "number" }).notNull(),
		team: text("team").notNull(),
		name: text("name").notNull(),
		position: char("position", { length: 1 }).notNull(),
		sweaterNumber: smallint("sweater_number"),
		toiMinutes: doublePrecision("toi_minutes"),
		shifts: smallint("shifts"),
		shots: smallint("shots"),
		blocks: smallint("blocks"),
		goals: smallint("goals"),
		sourceFetchId: bigint("source_fetch_id", { mode: "number" }).references(() => sourceFetches.id),
	},
	(t) => [primaryKey({ columns: [t.gameId, t.nhlPlayerId] }), index("player_boxscore_usage_team_idx").on(t.team)],
).enableRLS();

/** MoneyPuck per-skater 5v5 / 5v4 seconds (power-play TOI evidence). */
export const playerSituationalToi = pgTable(
	"player_situational_toi",
	{
		gameId: bigint("game_id", { mode: "number" }).notNull(),
		nhlPlayerId: bigint("nhl_player_id", { mode: "number" }).notNull(),
		team: text("team").notNull(),
		situation: text("situation").notNull(),
		seconds: doublePrecision("seconds").notNull(),
		sourceFetchId: bigint("source_fetch_id", { mode: "number" }).references(() => sourceFetches.id),
	},
	(t) => [primaryKey({ columns: [t.gameId, t.nhlPlayerId, t.situation] })],
).enableRLS();

/**
 * Game-log provider ID → official NHL player ID, derived from boxscore matches
 * (`@mainer/core/player-identity`). A provider ID without a row is unmapped.
 */
export const playerIdentity = pgTable("player_identity", {
	sourcePlayerId: text("source_player_id").primaryKey(),
	nhlPlayerId: bigint("nhl_player_id", { mode: "number" }).notNull().unique(),
	/** Boxscore games in which the two IDs matched. */
	matchedGames: integer("matched_games").notNull(),
}).enableRLS();

/** Official current roster + reconciled previous-game skaters, as observed for a slate day. */
export const rosters = pgTable(
	"rosters",
	{
		slateDay: day("slate_day").notNull(),
		team: char("team", { length: 3 }).notNull(),
		retrievedAt: tstz("retrieved_at").notNull(),
		lastGameId: bigint("last_game_id", { mode: "number" }),
		lastGameDate: day("last_game_date"),
		fetchError: text("fetch_error"),
		lastGameFetchError: text("last_game_fetch_error"),
		payload: jsonb("payload").notNull(),
	},
	(t) => [primaryKey({ columns: [t.slateDay, t.team] })],
).enableRLS();

/** Observed previous-game lines and PP/PK units (daily.hockey), one row per unit. */
export const lineupObservations = pgTable(
	"lineup_observations",
	{
		slateDay: day("slate_day").notNull(),
		team: char("team", { length: 3 }).notNull(),
		unit: text("unit").notNull(),
		players: text("players").array().notNull(),
		observedDate: day("observed_date").notNull(),
		scope: text("scope").notNull(),
		sourceUrl: text("source_url").notNull(),
		recordedAt: tstz("recorded_at").notNull(),
	},
	(t) => [primaryKey({ columns: [t.slateDay, t.team, t.unit] })],
).enableRLS();

/** packages/ingest/data/verified_coaching_library.json reviews (hand-curated; expire after 7 days at read time). */
export const coachingReviews = pgTable(
	"coaching_reviews",
	{
		team: char("team", { length: 3 }).notNull(),
		reviewedOn: day("reviewed_on").notNull(),
		name: text("name").notNull(),
		style: text("style").notNull(),
		commentary: text("commentary").notNull(),
		implication: text("implication").notNull(),
		sourceTitle: text("source_title").notNull(),
		url: text("url").notNull(),
		sourcePublishedOn: text("source_published_on"),
		record: jsonb("record").notNull(),
		sourcePolicy: text("source_policy"),
		importedAt: tstz("imported_at").notNull().defaultNow(),
	},
	(t) => [primaryKey({ columns: [t.team, t.reviewedOn] })],
).enableRLS();

/** mainer-collector-v1 snapshots. `publishable` encodes the >=28/32 MoneyPuck gate. */
export const collectorSnapshots = pgTable(
	"collector_snapshots",
	{
		id: bigserial("id", { mode: "number" }).primaryKey(),
		runId: uuid("run_id").references(() => ingestRuns.id),
		asOf: day("as_of").notNull(),
		season: text("season").notNull(),
		generatedAt: tstz("generated_at").notNull(),
		schemaVersion: text("schema_version").notNull(),
		moneyTeamsOk: smallint("money_teams_ok").notNull(),
		playerCount: integer("player_count").notNull(),
		publishable: boolean("publishable").notNull(),
		payload: jsonb("payload").notNull(),
	},
	(t) => [uniqueIndex("collector_snapshots_asof_generated_uq").on(t.asOf, t.generatedAt)],
).enableRLS();

export const auditReports = pgTable("audit_reports", {
	id: bigserial("id", { mode: "number" }).primaryKey(),
	snapshotId: bigint("snapshot_id", { mode: "number" })
		.notNull()
		.unique()
		.references(() => collectorSnapshots.id),
	passed: boolean("passed").notNull(),
	failure: text("failure"),
	payload: jsonb("payload"),
	createdAt: tstz("created_at").notNull().defaultNow(),
}).enableRLS();

/** mainer-matchups-v1 research documents (pregame pipeline A or full-slate pipeline B input). */
export const matchupResearch = pgTable(
	"matchup_research",
	{
		id: bigserial("id", { mode: "number" }).primaryKey(),
		runId: uuid("run_id").references(() => ingestRuns.id),
		slateDay: day("slate_day").notNull(),
		mode: researchMode("mode").notNull(),
		generatedAt: tstz("generated_at").notNull(),
		schemaVersion: text("schema_version").notNull(),
		snapshotAsOf: day("snapshot_as_of").notNull(),
		gameCount: smallint("game_count").notNull(),
		readyGames: smallint("ready_games").notNull(),
		coverageKeys: text("coverage_keys").array().notNull(),
		payload: jsonb("payload").notNull(),
	},
	(t) => [uniqueIndex("matchup_research_day_mode_generated_uq").on(t.slateDay, t.mode, t.generatedAt)],
).enableRLS();

/** mainer-hobby-briefing-v1 documents; every assembled briefing is kept. */
export const hobbyBriefings = pgTable(
	"hobby_briefings",
	{
		id: bigserial("id", { mode: "number" }).primaryKey(),
		runId: uuid("run_id").references(() => ingestRuns.id),
		slateDay: day("slate_day").notNull(),
		generatedAt: tstz("generated_at").notNull(),
		schemaVersion: text("schema_version").notNull(),
		quality: jsonb("quality").notNull(),
		coverageKeys: text("coverage_keys").array().notNull(),
		payload: jsonb("payload").notNull(),
	},
	(t) => [uniqueIndex("hobby_briefings_day_generated_uq").on(t.slateDay, t.generatedAt)],
).enableRLS();

/**
 * The research document currently served for a slate day and kind ('hobby' or
 * 'pregame'). A DB trigger rejects an update whose coverage_keys are not a
 * superset of the stored ones (non-degrading same-day refresh).
 */
export const researchCurrent = pgTable(
	"research_current",
	{
		slateDay: day("slate_day").notNull(),
		kind: text("kind").notNull(),
		documentId: bigint("document_id", { mode: "number" }).notNull(),
		coverageKeys: text("coverage_keys").array().notNull(),
		updatedAt: tstz("updated_at").notNull().defaultNow(),
	},
	(t) => [primaryKey({ columns: [t.slateDay, t.kind] })],
).enableRLS();

/** Immutable first pregame freeze per Eastern day: insert-only (trigger rejects UPDATE/DELETE). */
export const pregameArchive = pgTable("pregame_archive", {
	slateDay: day("slate_day").primaryKey(),
	schemaVersion: text("schema_version").notNull(),
	capturedAt: tstz("captured_at").notNull(),
	dataSnapshotAsOf: day("data_snapshot_as_of").notNull(),
	method: text("method").notNull(),
	rules: text("rules").notNull(),
	payload: jsonb("payload").notNull(),
	insertedAt: tstz("inserted_at").notNull().defaultNow(),
}).enableRLS();

/** Frozen candidates, insert-only like their archive. */
export const pregameCandidates = pgTable(
	"pregame_candidates",
	{
		slateDay: day("slate_day")
			.notNull()
			.references(() => pregameArchive.slateDay),
		ordinal: smallint("ordinal").notNull(),
		gameId: bigint("game_id", { mode: "number" }).notNull(),
		startUtc: tstz("start_utc").notNull(),
		team: text("team").notNull(),
		awayTeam: text("away_team").notNull(),
		homeTeam: text("home_team").notNull(),
		player: text("player").notNull(),
		sourcePlayerId: text("source_player_id").notNull(),
		market: text("market").notNull(),
		l10Hits: smallint("l10_hits").notNull(),
		l10Games: smallint("l10_games").notNull(),
		l5Hits: smallint("l5_hits"),
		l5Games: smallint("l5_games"),
		evidenceTier: text("evidence_tier"),
		momentum: text("momentum"),
		opponentPercentile: doublePrecision("opponent_percentile"),
	},
	(t) => [primaryKey({ columns: [t.slateDay, t.ordinal] })],
).enableRLS();

/** Latest settlement per frozen candidate (pending -> hit/miss/unverified as finals verify). */
export const settlements = pgTable(
	"settlements",
	{
		slateDay: day("slate_day").notNull(),
		ordinal: smallint("ordinal").notNull(),
		status: settlementStatus("status").notNull(),
		hit: boolean("hit"),
		actual: smallint("actual"),
		reason: text("reason"),
		throughDate: day("through_date").notNull(),
		settledAt: tstz("settled_at").notNull(),
		runId: uuid("run_id").references(() => ingestRuns.id),
	},
	(t) => [primaryKey({ columns: [t.slateDay, t.ordinal] })],
).enableRLS();

/** NHL games verified as OFF/FINAL; reusable forever (legacy verified_final_game_ids). */
export const verifiedFinalGames = pgTable("verified_final_games", {
	gameId: bigint("game_id", { mode: "number" }).primaryKey(),
	state: text("state").notNull(),
	verifiedAt: tstz("verified_at").notNull(),
}).enableRLS();

/** mainer-backtest-v1 reports. */
export const backtestReports = pgTable(
	"backtest_reports",
	{
		id: bigserial("id", { mode: "number" }).primaryKey(),
		runId: uuid("run_id").references(() => ingestRuns.id),
		throughDate: day("through_date").notNull(),
		generatedAt: tstz("generated_at").notNull().default(sql`now()`),
		schemaVersion: text("schema_version").notNull(),
		payload: jsonb("payload").notNull(),
	},
	(t) => [index("backtest_reports_through_idx").on(t.throughDate)],
).enableRLS();
