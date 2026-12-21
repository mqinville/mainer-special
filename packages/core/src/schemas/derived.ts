/**
 * Derived artifact contracts. JSON keys deliberately keep the legacy
 * snake_case names so (a) golden parity compares values 1:1 with the Python
 * output, and (b) the existing data/*.json history imports without mapping.
 * Missing values are `null` plus a status, never 0.
 */
import { z } from "zod";

const loose = z.looseObject;

export const IsoDateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
export const TeamCodeSchema = z.string().min(2).max(4);
export const nullableNumber = z.number().nullable();

export const MARKETS = ["sog2", "blocks2", "points1", "assists1"] as const;
export const MarketSchema = z.enum(MARKETS);
export type Market = z.infer<typeof MarketSchema>;

/** NHL api-web gameState values. OVER is emitted briefly between CRIT and FINAL. */
export const GAME_STATES = ["FUT", "PRE", "LIVE", "CRIT", "OVER", "FINAL", "OFF"] as const;
export const GameStateSchema = z.enum(GAME_STATES);
export type GameState = z.infer<typeof GameStateSchema>;
const UPCOMING: Record<string, true> = { FUT: true, PRE: true };
const FINAL: Record<string, true> = { OFF: true, FINAL: true };
/** Pregame states eligible for the shortlist and the pregame archive. */
export const isUpcomingState = (state: unknown): boolean => typeof state === "string" && UPCOMING[state] === true;
/** Official completed states; the only states settlement may use. */
export const isFinalState = (state: unknown): boolean => typeof state === "string" && FINAL[state] === true;
/** `isFinalState(str(game.get("gameState", "")).upper())` for a raw NHL schedule game or boxscore. */
export const isFinalGame = (game: { gameState?: unknown }): boolean =>
	isFinalState(String(game.gameState ?? "").toUpperCase());

export const EvidenceTierSchema = z.enum(["aligned", "history", "context", "mixed"]);
export type EvidenceTier = z.infer<typeof EvidenceTierSchema>;
export const MomentumLevelSchema = z.enum(["rising", "declining", "stable", "mixed", "unavailable"]);
export type MomentumLevel = z.infer<typeof MomentumLevelSchema>;
export const InterestLevelSchema = z.enum(["strong", "mixed", "watch", "neutral", "unavailable"]);
export type InterestLevel = z.infer<typeof InterestLevelSchema>;
export const DataStatusSchema = z.enum(["ready", "stale_or_incomplete", "started", "incomplete"]);
export type DataStatus = z.infer<typeof DataStatusSchema>;
export const SettlementStatusSchema = z.enum(["hit", "miss", "unverified", "pending"]);
export type SettlementStatus = z.infer<typeof SettlementStatusSchema>;

// ---------------------------------------------------------------- collector (mainer-collector-v1)

export const MarketWindowSchema = z.object({
	hits: z.number().int(),
	games: z.number().int(),
	rate: z.number(),
	mean: z.number(),
});
export type MarketWindow = z.infer<typeof MarketWindowSchema>;
export const PlayerMarketWindowsSchema = z.object({
	sog2: MarketWindowSchema,
	blocks2: MarketWindowSchema,
	points1: MarketWindowSchema,
	assists1: MarketWindowSchema,
});
export type PlayerMarketWindows = z.infer<typeof PlayerMarketWindowsSchema>;

export const SkaterGameSchema = z.object({
	date: IsoDateSchema,
	player: z.string(),
	source_player_id: z.string(),
	team: z.string(),
	opponent: z.string(),
	position: z.string(),
	goals: z.number().int(),
	assists: z.number().int(),
	points: z.number().int(),
	shots: z.number().int(),
	blocks: z.number().int(),
});
export type SkaterGame = z.infer<typeof SkaterGameSchema>;

export const PlayerWindowsSchema = z.object({
	player: z.string(),
	/** Provider-stable ID, NOT the official NHL player ID. */
	source_player_id: z.string(),
	latest_team: z.string(),
	position: z.string(),
	last_date: IsoDateSchema,
	games_in_source: z.number().int(),
	l5: PlayerMarketWindowsSchema.nullable(),
	l10: PlayerMarketWindowsSchema.nullable(),
	recent_games: z.array(SkaterGameSchema),
});
export type PlayerWindows = z.infer<typeof PlayerWindowsSchema>;

export const TEAM_METRICS = [
	"xgf60",
	"xga60",
	"cf60",
	"ca60",
	"ff60",
	"fa60",
	"hdf60",
	"hda60",
	"xg_share",
	"corsi_share",
	"fenwick_share",
] as const;
export type TeamMetric = (typeof TEAM_METRICS)[number];

export const TeamWindowSchema = z.object({
	games: z.number().int(),
	first_date: IsoDateSchema,
	last_date: IsoDateSchema,
	game_ids: z.array(z.string()),
	xgf60: nullableNumber,
	xga60: nullableNumber,
	cf60: nullableNumber,
	ca60: nullableNumber,
	ff60: nullableNumber,
	fa60: nullableNumber,
	hdf60: nullableNumber,
	hda60: nullableNumber,
	xg_share: nullableNumber,
	corsi_share: nullableNumber,
	fenwick_share: nullableNumber,
});
export type TeamWindow = z.infer<typeof TeamWindowSchema>;

export const TeamSnapshotSchema = z.object({
	l5: TeamWindowSchema.nullable(),
	l10: TeamWindowSchema.nullable(),
	available_games: z.number().int(),
	last_date: IsoDateSchema.nullable(),
});
export type TeamSnapshot = z.infer<typeof TeamSnapshotSchema>;

export const ReleaseSourceSchema = z.object({
	release_date: IsoDateSchema,
	url: z.string(),
	sha: z.string(),
	name: z.string(),
});
export type ReleaseSource = z.infer<typeof ReleaseSourceSchema>;

export const Team5v5SourceSchema = z.union([
	z.object({ status: z.literal("ok"), url: z.string(), games: z.number().int(), last_date: IsoDateSchema }),
	z.object({ status: z.literal("missing"), url: z.string(), error: z.string() }),
]);
export type Team5v5Source = z.infer<typeof Team5v5SourceSchema>;

export const CollectorAuditSchema = z.object({
	generated_at_utc: z.string(),
	as_of: IsoDateSchema,
	skater_source: ReleaseSourceSchema,
	goalie_source: ReleaseSourceSchema,
	skater_rows: z.number().int(),
	goalie_rows: z.number().int(),
	team_5v5_sources: z.record(z.string(), Team5v5SourceSchema),
	warnings: z.array(z.string()),
});
export type CollectorAudit = z.infer<typeof CollectorAuditSchema>;

export const COLLECTOR_SCHEMA = "mainer-collector-v1";
export const CollectorSnapshotSchema = z.object({
	schema_version: z.literal(COLLECTOR_SCHEMA),
	season: z.string(),
	as_of: IsoDateSchema,
	audit: CollectorAuditSchema,
	players: z.array(PlayerWindowsSchema),
	teams: z.record(z.string(), TeamSnapshotSchema),
	goalie_rows: z.array(z.record(z.string(), z.string().optional())),
});
export type CollectorSnapshot = z.infer<typeof CollectorSnapshotSchema>;

/** src.audit output. */
export const AuditReportSchema = z.object({
	snapshot_as_of: IsoDateSchema,
	latest_5v5_date: IsoDateSchema,
	players: z.number().int(),
	skater_games: z.number().int(),
	"5v5_sources_ok": z.number().int(),
	complete_team_l5: z.number().int(),
	complete_team_l10: z.number().int(),
	missing_team_l10: z.array(z.string()),
	warnings: z.array(z.string()),
});
export type AuditReport = z.infer<typeof AuditReportSchema>;

// ---------------------------------------------------------------- supporting research

export const FormGameSchema = z.object({
	game_id: z.string(),
	date: IsoDateSchema,
	opponent: z.string(),
	result: z.enum(["W", "L", "OTL"]),
	score: z.string(),
	finish: z.enum(["REG", "OT", "SO"]),
});
export type FormGame = z.infer<typeof FormGameSchema>;

export const TeamAssetAuditSchema = z.object({
	form_ok: z.array(z.string()),
	form_missing: z.record(z.string(), z.string()),
	logos_ok: z.array(z.string()),
	logos_missing: z.record(z.string(), z.string()),
});
export type TeamAssetAudit = z.infer<typeof TeamAssetAuditSchema>;

export const TeamAssetsSchema = z.object({
	teams: z.record(z.string(), z.array(FormGameSchema)),
	logo_assets: z.record(z.string(), z.string()),
	audit: TeamAssetAuditSchema,
});
export type TeamAssets = z.infer<typeof TeamAssetsSchema>;

export const DeploymentUsageSchema = loose({
	source: z.string(),
	scope: z.string(),
	games_available: z.number().int(),
	team_games_checked: z.number().int(),
	recent_5_team_games_appearances: z.number().int(),
	prior_5_team_games_appearances: z.number().int(),
	avg_toi_min: nullableNumber,
	avg_toi_last5_team_games_min: nullableNumber,
	avg_toi_previous5_team_games_min: nullableNumber,
	toi_recent_change_min: nullableNumber,
	avg_shifts: nullableNumber,
	latest_game_id: z.string().nullable(),
	situational_source: z.string().optional(),
	situational_games_verified: z.number().int().optional(),
	situational_recent_appearances: z.number().int().optional(),
	situational_prior_appearances: z.number().int().optional(),
	avg_5v5_toi_last5_min: nullableNumber.optional(),
	avg_pp_5v4_toi_last5_min: nullableNumber.optional(),
	pp_5v4_recent_change_min: nullableNumber.optional(),
	toi_5v5_recent_change_min: nullableNumber.optional(),
});
export type DeploymentUsage = z.infer<typeof DeploymentUsageSchema>;

export const UnavailableSchema = z.object({ status: z.literal("unavailable"), error: z.string().optional() });

export const SituationalAuditSchema = z.object({
	teams_ok: z.array(z.string()),
	teams_missing: z.record(z.string(), z.string()),
	players_with_split: z.number().int(),
});
export type SituationalAudit = z.infer<typeof SituationalAuditSchema>;

export const DeploymentAuditSchema = z.union([
	z.object({
		games_requested: z.number().int(),
		games_downloaded: z.number().int(),
		boxscore_failures: z.record(z.string(), z.string()),
		players_matched: z.number().int(),
		ambiguous_skater_names: z.number().int(),
		situational: z.union([SituationalAuditSchema, UnavailableSchema]).optional(),
	}),
	UnavailableSchema.extend({ situational: z.unknown().optional() }),
]);
export type DeploymentAudit = z.infer<typeof DeploymentAuditSchema>;

export const ScreeningSchema = z.object({
	tier: EvidenceTierSchema,
	label: z.string(),
	evidence: z.array(z.string()),
	cautions: z.array(z.string()),
	method: z.string(),
});
export type Screening = z.infer<typeof ScreeningSchema>;

export const MomentumSchema = z.object({
	level: MomentumLevelSchema,
	label: z.string(),
	changes: z.object({ total_toi: nullableNumber, pp_toi: nullableNumber, shots: nullableNumber }),
	observed_metrics: z.number().int(),
	notes: z.array(z.string()),
	method: z.string(),
	source_windows: z.string(),
});
export type Momentum = z.infer<typeof MomentumSchema>;

export const PlayerOpportunitySchema = z.object({
	player: z.string(),
	source_player_id: z.string(),
	team: z.string(),
	opponent: z.string(),
	market: MarketSchema,
	l10_hits: z.number().int(),
	l10_games: z.number().int(),
	l5_hits: z.number().int().nullable(),
	l5_games: z.number().int().nullable(),
	historical_rate_l10: z.number(),
	opponent_5v5_column: z.string(),
	opponent_5v5_value: nullableNumber,
	opponent_league_percentile: nullableNumber,
	own_team_5v5_column: z.string(),
	own_team_5v5_value: nullableNumber,
	own_team_league_percentile: nullableNumber,
	screening: ScreeningSchema,
	deployment: DeploymentUsageSchema.nullable(),
	opportunity_momentum: MomentumSchema,
	opportunity_notes: z.array(z.string()),
});
export type PlayerOpportunity = z.infer<typeof PlayerOpportunitySchema>;

export const RollingMetricsSchema = z.object({
	shots_for: z.number(),
	shots_against: z.number(),
	blocks_for: z.number(),
	blocks_against: z.number(),
	goals_for: z.number(),
	goals_against: z.number(),
});
export const RollingWindowSchema = z.object({
	expected: z.number().int(),
	covered: z.number().int(),
	complete: z.boolean(),
	missing_game_ids: z.array(z.number().int()),
	first_date: IsoDateSchema.nullable(),
	last_date: IsoDateSchema.nullable(),
	metrics: RollingMetricsSchema.nullable(),
});
export type RollingWindow = z.infer<typeof RollingWindowSchema>;
export const RollingTeamSchema = z.object({ l5: RollingWindowSchema, l10: RollingWindowSchema });
export type RollingTeam = z.infer<typeof RollingTeamSchema>;

export const RollingPressureSchema = z.object({
	schema_version: z.literal("mainer-all-situations-pressure-v1"),
	source: z.string(),
	as_of: IsoDateSchema,
	teams: z.record(z.string(), RollingTeamSchema),
	audit: z.object({
		official_games_requested: z.number().int(),
		boxscores_verified: z.number().int(),
		issues: z.record(z.string(), z.string()),
	}),
});
export type RollingPressure = z.infer<typeof RollingPressureSchema>;

// ---------------------------------------------------------------- matchups (mainer-matchups-v1)

export const MatchupGameInfoSchema = z.object({
	id: z.string(),
	away: z.string(),
	home: z.string(),
	start_utc: z.string(),
	start_eastern: z.string().optional(),
	game_state: z.string(),
	venue: z.string().nullable().optional(),
});
export type MatchupGameInfo = z.infer<typeof MatchupGameInfoSchema>;

export const FreshnessSchema = z.object({
	last_game_date: IsoDateSchema.nullable(),
	days_old: z.number().int().nullable(),
	ok: z.boolean(),
});

export const AssessmentSchema = loose({
	status: z.enum(["descriptive_only", "insufficient_data"]),
	lean: z.string().nullable(),
	advantages: z.record(z.string(), z.number().int()).optional(),
	notes: z.array(z.string()),
	limitations: z.string().optional(),
});
export type Assessment = z.infer<typeof AssessmentSchema>;

export const InterestSchema = z.object({
	level: InterestLevelSchema,
	label: z.string(),
	reasons: z.array(z.string()),
});
export type Interest = z.infer<typeof InterestSchema>;

export const TeamWindowsPairSchema = z.object({
	l5: TeamWindowSchema.nullable().optional(),
	l10: TeamWindowSchema.nullable().optional(),
});

export const AllSituationsPressureSchema = z.object({
	away: RollingTeamSchema.nullable(),
	home: RollingTeamSchema.nullable(),
	source: z.string(),
	as_of: IsoDateSchema,
});

export const MatchupGameSchema = loose({
	game: MatchupGameInfoSchema,
	data_status: DataStatusSchema,
	source_freshness: z.record(z.string(), FreshnessSchema).optional(),
	last10_form: z.object({ away: z.array(FormGameSchema).nullable(), home: z.array(FormGameSchema).nullable() }),
	team_logos: z.object({ away: z.string().nullable(), home: z.string().nullable() }),
	away_team: TeamWindowsPairSchema,
	home_team: TeamWindowsPairSchema,
	tactical_signals: z.object({ away_attacking_home: z.array(z.string()), home_attacking_away: z.array(z.string()) }),
	matchup_assessment: AssessmentSchema,
	review_interest: InterestSchema,
	player_opportunities: z.record(z.string(), z.array(PlayerOpportunitySchema)),
	unverified: z.array(z.string()).optional(),
	all_situations_pressure: AllSituationsPressureSchema.optional(),
});
export type MatchupGame = z.infer<typeof MatchupGameSchema>;

export const ShortlistEntrySchema = z.object({
	game_index: z.number().int(),
	game_id: z.string(),
	away: z.string(),
	home: z.string(),
	team: z.string(),
	player: z.string(),
	source_player_id: z.string().nullable(),
	market: MarketSchema,
	l10_hits: z.number().int(),
	l10_games: z.number().int(),
	l5_hits: z.number().int().nullable(),
	l5_games: z.number().int().nullable(),
	evidence_tier: z.string(),
	momentum: z.string(),
	opponent_percentile: nullableNumber,
	opponent_metric: z.string().nullable(),
});
export type ShortlistEntry = z.infer<typeof ShortlistEntrySchema>;

export const LineupEvidenceSchema = loose({
	scope: z.string().optional(),
	observed_date: z.string(),
	source_url: z.string(),
});
export const LineupTeamSchema = loose({
	forwards: z.array(z.array(z.string())).optional(),
	defense: z.array(z.array(z.string())).optional(),
	goalies: z.array(z.string()).optional(),
	special_teams: z.array(z.array(z.string())).optional(),
	special_teams_evidence: loose({
		scope: z.string().optional(),
		observed_date: z.string().optional(),
		source_title: z.string().optional(),
		source_url: z.string().optional(),
		note: z.string().optional(),
	}).optional(),
	lineup_evidence: LineupEvidenceSchema,
});
export type LineupTeam = z.infer<typeof LineupTeamSchema>;

export const LineupProfilesSchema = loose({
	as_of: IsoDateSchema,
	published_date: IsoDateSchema.optional(),
	status: z.string().optional(),
	source: loose({
		title: z.string().optional(),
		publisher: z.string().optional(),
		url: z.string().optional(),
	}).optional(),
	notes: z.string().optional(),
	teams: z.record(z.string(), LineupTeamSchema),
});
export type LineupProfiles = z.infer<typeof LineupProfilesSchema>;

export const LINEUP_ISSUE_TYPES = [
	"missing_observed_5v5_line",
	"special_team_unit_not_observed",
	"penalty_kill_skater_count_unverified",
	"power_play_skater_count_unverified",
	"official_last_game_player_identity_unresolved",
	"observation_date_unverified",
	"official_roster_identity_unverified",
	"source_page_structure_unavailable",
	"source_parse_unverified",
] as const;
export const LineupAuditSchema = z.object({
	as_of: z.string(),
	games_covered: z.number().int(),
	team_count: z.number().int(),
	expected_teams: z.array(z.string()),
	team_page_fallback_teams: z.array(z.string()),
	verified_teams: z.array(z.string()),
	missing_teams: z.array(z.string()),
	issues: z.record(z.string(), z.string()),
	issue_types: z.record(z.string(), z.enum(LINEUP_ISSUE_TYPES)),
	source_urls: z.array(z.string()),
});
export type LineupAudit = z.infer<typeof LineupAuditSchema>;

export const CoachProfileSchema = loose({
	name: z.string(),
	style: z.string(),
	commentary: z.string(),
	implication: z.string(),
	source_title: z.string(),
	url: z.string(),
	reviewed_on: IsoDateSchema,
	review_age_days: z.number().int(),
	source_published_on: z.string().nullable().optional(),
});
export type CoachProfile = z.infer<typeof CoachProfileSchema>;

export const CoachingProfilesSchema = loose({
	as_of: IsoDateSchema,
	note: z.string(),
	teams: z.record(z.string(), CoachProfileSchema),
	reviewed_on: IsoDateSchema.optional(),
	review_age_days: z.number().int().optional(),
	reviewed_on_by_team: z.record(z.string(), IsoDateSchema).optional(),
});
export type CoachingProfiles = z.infer<typeof CoachingProfilesSchema>;

/** packages/ingest/data/verified_coaching_library.json (hand-curated). */
export const CoachingLibrarySchema = loose({
	reviewed_on: z.string().optional(),
	source_policy: z.string().optional(),
	teams: z.record(z.string(), loose({})).optional(),
});
export type CoachingLibrary = z.infer<typeof CoachingLibrarySchema>;

// ---------------------------------------------------------------- prospective audit

export const PREGAME_SCHEMA = "mainer-pregame-v1";
export const PregameCandidateSchema = z.object({
	game_id: z.string(),
	start_utc: z.string(),
	away: z.string(),
	home: z.string(),
	team: z.string(),
	player: z.string(),
	source_player_id: z.string(),
	market: z.string(),
	l10_hits: z.number().int(),
	l10_games: z.number().int(),
	l5_hits: z.number().int().nullable(),
	l5_games: z.number().int().nullable(),
	evidence_tier: z.string().nullable(),
	momentum: z.string().nullable(),
	opponent_percentile: nullableNumber,
});
export type PregameCandidate = z.infer<typeof PregameCandidateSchema>;

export const PregameArchiveSchema = z.object({
	schema_version: z.literal(PREGAME_SCHEMA),
	slate_date_eastern: IsoDateSchema,
	captured_at_utc: z.string(),
	data_snapshot_as_of: IsoDateSchema,
	method: z.string(),
	rules: z.string(),
	candidates: z.array(PregameCandidateSchema),
});
export type PregameArchive = z.infer<typeof PregameArchiveSchema>;

export const SettledEntrySchema = PregameCandidateSchema.extend({
	slate_date_eastern: IsoDateSchema,
	status: SettlementStatusSchema,
	hit: z.boolean().nullable(),
	actual: z.number().int().nullable(),
	reason: z.string().nullable(),
});
export type SettledEntry = z.infer<typeof SettledEntrySchema>;

export const AggregateSchema = z.object({
	screened: z.number().int(),
	resolved: z.number().int(),
	hits: z.number().int(),
	misses: z.number().int(),
	unverified: z.number().int(),
	pending: z.number().int(),
	observed_hit_rate: nullableNumber,
});
export type Aggregate = z.infer<typeof AggregateSchema>;

export const BACKTEST_SCHEMA = "mainer-backtest-v1";
export const BacktestReportSchema = z.object({
	schema_version: z.literal(BACKTEST_SCHEMA),
	through_date: IsoDateSchema,
	evaluation: z.string(),
	archive_days: z.number().int(),
	summary: AggregateSchema,
	by_market: z.record(z.string(), AggregateSchema),
	by_evidence_tier: z.record(z.string(), AggregateSchema),
	entries: z.array(SettledEntrySchema),
	source_as_of: IsoDateSchema.nullable().optional(),
	final_games_verified: z.number().int().optional(),
	verified_final_game_ids: z.array(z.string()).optional(),
});
export type BacktestReport = z.infer<typeof BacktestReportSchema>;

// ---------------------------------------------------------------- matchup feed + hobby briefing

export const MATCHUPS_SCHEMA = "mainer-matchups-v1";
export const MatchupFeedSchema = loose({
	schema_version: z.literal(MATCHUPS_SCHEMA),
	slate_date_eastern: IsoDateSchema,
	generated_at_utc: z.string(),
	data_snapshot_as_of: IsoDateSchema,
	schedule_source: z.string().optional(),
	screening_definition: z.string().optional(),
	team_asset_audit: TeamAssetAuditSchema.or(z.object({})),
	deployment_audit: DeploymentAuditSchema.optional(),
	slate_shortlist: z.array(ShortlistEntrySchema),
	slate_shortlist_method: z.string().optional(),
	games: z.array(MatchupGameSchema),
	games_upcoming: z.number().int(),
	all_situations_pressure_audit: z.union([RollingPressureSchema.shape.audit, UnavailableSchema]).optional(),
	source_snapshot_collected_at_utc: z.string().nullable().optional(),
	review_only: z.boolean().optional(),
	publication_ready: z.boolean().optional(),
	source_status: z.string().optional(),
	source_url: z.string().nullable().optional(),
	historical_games_through: IsoDateSchema.optional(),
	research_generated_at_utc: z.string().nullable().optional(),
	hobby_release: z.boolean().optional(),
	lineup_profiles: LineupProfilesSchema.optional(),
	coaching_profiles: CoachingProfilesSchema.optional(),
	backtest_results: BacktestReportSchema.optional(),
});
export type MatchupFeed = z.infer<typeof MatchupFeedSchema>;

export const HobbyQualitySchema = z.object({
	schedule: z.literal("official_nhl"),
	team_form_covered: z.number().int(),
	research_matchups_used: z.number().int(),
	research_matchups_total: z.number().int(),
	ready_research_matchups: z.number().int(),
	lineup_teams: z.number().int(),
	coaching_teams: z.number().int(),
	missing_optional_evidence_is_not_zero: z.literal(true),
});
export type HobbyQuality = z.infer<typeof HobbyQualitySchema>;

export const HOBBY_SCHEMA = "mainer-hobby-briefing-v1";
export const HobbyBriefingSchema = z.object({
	schema_version: z.literal(HOBBY_SCHEMA),
	slate_date_eastern: IsoDateSchema,
	generated_at_utc: z.string(),
	quality: HobbyQualitySchema,
	briefing: MatchupFeedSchema,
});
export type HobbyBriefing = z.infer<typeof HobbyBriefingSchema>;

/** fetch_official_rosters output per team: NHL roster + reconciled previous game, or a fetch error. */
export const LastGameSkaterSchema = z.object({
	name: z.string(),
	sweaterNumber: z.number(),
	position: z.enum(["F", "D"]),
	playerId: z.number().nullable().optional(),
});
export const OfficialRosterSchema = loose({
	forwards: z.array(loose({})).optional(),
	defensemen: z.array(loose({})).optional(),
	goalies: z.array(loose({})).optional(),
	last_game_date: IsoDateSchema.optional(),
	last_game_id: z.number().optional(),
	last_game_roster_source: z.string().optional(),
	last_game_skaters: z.array(LastGameSkaterSchema).optional(),
	last_game_fetch_error: z.string().optional(),
	fetch_error: z.string().optional(),
});
export type OfficialRoster = z.infer<typeof OfficialRosterSchema>;
