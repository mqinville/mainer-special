/**
 * Usable-first NHL hobby briefing (port of scripts/build_hobby_briefing.py
 * `build`). Only schedule identity/date gates publication; source-backed form,
 * players, 5v5 and other research are optional and may be incomplete. Missing
 * figures are never rebranded as zero and candidates are never invented.
 */
import { buildCurrentSlateReview } from "./current-slate-review.ts";
import { ValueError } from "./errors.ts";
import { pyStr } from "./names.ts";
import { officialGames, pyFromIsoformat, SCORE_URL } from "./official-slate.ts";
import { truthy } from "./py.ts";
import {
	type CoachingLibrary,
	type HobbyBriefing,
	isUpcomingState,
	MATCHUPS_SCHEMA,
	type MatchupFeed,
	type MatchupGame,
	HOBBY_SCHEMA as SCHEMA,
	type TeamAssets,
} from "./schemas/derived.ts";
import { shortlist } from "./shortlist.ts";
import { priorDay, utcIso } from "./time.ts";
import { enrichCoaching } from "./verified-coaches.ts";

export const HOBBY_SCHEMA = SCHEMA;

type Json = Record<string, unknown>;
const isObject = (value: unknown): value is Json =>
	typeof value === "object" && value !== null && !Array.isArray(value);
const get = (obj: Json, key: string, fallback: unknown = undefined): unknown =>
	Object.hasOwn(obj, key) ? obj[key] : fallback;

const RESEARCH_FIELDS = [
	"away_team",
	"home_team",
	"player_opportunities",
	"tactical_signals",
	"matchup_assessment",
	"review_interest",
	"all_situations_pressure",
	"source_freshness",
] as const;

/** Python `fromisoformat(str(value).replace("Z", "+00:00"))` returning null where Python raised. */
function parseStart(value: unknown): { ms: number; aware: boolean } | null {
	try {
		return pyFromIsoformat(pyStr(value).replace("Z", "+00:00"));
	} catch {
		return null;
	}
}

export interface HobbyBriefingOptions {
	assets?: TeamAssets | null;
	research?: unknown;
	lineups?: unknown;
	generatedAt?: string | null;
	strictHistory?: boolean;
	coachingLibrary?: CoachingLibrary | Json | null;
	/** Assembly instant (the pipeline's `ctx.now()`); stamps `generated_at_utc` when `generatedAt` is absent. */
	now: Date;
}

/** Official-schedule briefing for `day`, enriched with any matching dated research, lineups and coaching. */
export function buildHobbyBriefing(
	day: string,
	scoreboard: unknown,
	{
		assets = null,
		research = null,
		lineups = null,
		generatedAt = null,
		strictHistory = false,
		coachingLibrary = null,
		now,
	}: HobbyBriefingOptions,
): HobbyBriefing {
	const games = officialGames(scoreboard, day);
	const generated = generatedAt || utcIso(now);
	const assembledAt = pyFromIsoformat(generated.replace("Z", "+00:00"));
	if (!assembledAt.aware) throw new ValueError("Generated timestamp requires a timezone");
	// Valid no-game days are publishable as an empty slate.
	const teams: Record<string, { status: string; blockers: string[] }> = {};
	for (const g of games) {
		for (const code of [g.away, g.home]) teams[code] = { status: "unverified", blockers: [] };
	}
	const probe = {
		schema: "mainer-current-slate-source-probe-v1",
		date_eastern: day,
		publication_ready: false,
		matchups: games,
		games: games.length,
		teams_expected: Object.keys(teams).length,
		teams,
		official_scoreboard: `${SCORE_URL}/${day}`,
	};
	let slate: Json = games.length
		? (buildCurrentSlateReview(probe, { generatedAt: generated, assets }) as Json)
		: {
				schema_version: MATCHUPS_SCHEMA,
				slate_date_eastern: day,
				data_snapshot_as_of: day,
				generated_at_utc: generated,
				games_upcoming: 0,
				games: [],
				slate_shortlist: [],
				review_only: true,
				publication_ready: false,
				team_asset_audit: assets && Object.keys(assets).length ? get(assets as unknown as Json, "audit", {}) : {},
			};
	const rows = slate.games as Json[];
	let usedResearch = 0;
	if (
		isObject(research) &&
		research.schema_version === MATCHUPS_SCHEMA &&
		research.slate_date_eastern === day &&
		research.data_snapshot_as_of === (strictHistory ? priorDay(day) : day)
	) {
		const old = new Map<string, Json>();
		for (const x of (get(research, "games", []) as Json[]) ?? []) {
			old.set(pyStr(get((get(x, "game", {}) as Json) ?? {}, "id", null)), x);
		}
		for (const row of rows) {
			const info = row.game as Json;
			const original = old.get(pyStr(info.id));
			if (!original) continue;
			const ref = get(original, "game", {}) as Json;
			const left = parseStart(get(ref, "start_utc", null));
			const right = parseStart(info.start_utc);
			const sameStart = !!left && !!right && left.aware && right.aware && left.ms === right.ms;
			if (
				pyStr(get(ref, "id", null)) !== pyStr(info.id) ||
				(["away", "home"] as const).some((key) => get(ref, key, null) !== get(info, key, null)) ||
				!sameStart
			) {
				continue;
			}
			for (const field of RESEARCH_FIELDS) if (Object.hasOwn(original, field)) row[field] = original[field];
			const rowForm = row.last10_form as Json;
			const rowLogos = row.team_logos as Json;
			if (truthy((get(original, "last10_form", {}) as Json).away) && !truthy(rowForm.away)) {
				row.last10_form = original.last10_form;
			}
			if (truthy((get(original, "team_logos", {}) as Json).away) && !truthy(rowLogos.away)) {
				row.team_logos = original.team_logos;
			}
			// "ready" concerns verified 5v5/players, NOT global readiness.
			row.data_status = get(original, "data_status", "incomplete");
			usedResearch += 1;
		}
		if (usedResearch && strictHistory) {
			slate.historical_games_through = priorDay(day);
			slate.source_snapshot_collected_at_utc = get(research, "source_snapshot_collected_at_utc", null);
			slate.research_generated_at_utc = get(research, "generated_at_utc", null);
			slate.slate_shortlist = shortlist(
				rows.map((row) => {
					const info = row.game as Json;
					const start = pyFromIsoformat(info.start_utc);
					return isUpcomingState(info.game_state) && start.ms > assembledAt.ms
						? row
						: { ...row, data_status: "started" };
				}) as MatchupGame[],
			);
		}
		if (usedResearch && !strictHistory) {
			slate.slate_shortlist = ((get(research, "slate_shortlist", []) as Json[]) ?? []).filter((x) => {
				if (!isObject(x) || typeof x.game_index !== "number" || !Number.isInteger(x.game_index)) return false;
				const index = x.game_index;
				return (
					index >= 0 &&
					index < rows.length &&
					rows[index].data_status === "ready" &&
					pyStr((rows[index].game as Json).id) === pyStr(get(x, "game_id", null))
				);
			});
			for (const key of ["lineup_profiles", "coaching_profiles", "backtest_results"]) {
				const item = get(research, key, null);
				if (truthy(item) && isObject(item) && get(item, "as_of", null) === day) slate[key] = item;
			}
		}
	}
	// Reuse the dated lineup collector independently of optional team/player success.
	// Collectors are partial by design: never require every team or every unit.
	if (isObject(lineups) && lineups.as_of === day && isObject(lineups.teams)) {
		const matching = new Set(rows.flatMap((row) => [(row.game as Json).away, (row.game as Json).home]));
		const filtered: Json = {};
		for (const [team, entry] of Object.entries(lineups.teams)) {
			if (!matching.has(team) || !isObject(entry)) continue;
			const evidence = get(entry, "lineup_evidence", {});
			const observed = isObject(evidence) ? get(evidence, "observed_date", "") : undefined;
			const url = isObject(evidence) ? get(evidence, "source_url", "") : undefined;
			if (
				typeof observed === "string" &&
				"0000-00-00" < observed &&
				observed < day &&
				typeof url === "string" &&
				url.startsWith("https://")
			) {
				filtered[team] = entry;
			}
		}
		if (Object.keys(filtered).length) slate.lineup_profiles = { ...lineups, teams: filtered };
	}
	if (strictHistory) slate = enrichCoaching(slate, coachingLibrary ?? {}, { allowPartial: true });
	slate.review_only = false;
	slate.publication_ready = false; // comprehensive certification is separately gated
	slate.hobby_release = true;
	slate.source_status = "partial_hobby_research";
	slate.schedule_source = `${SCORE_URL}/${day}`;
	const finalRows = slate.games as Json[];
	const lineupTeams = isObject(slate.lineup_profiles) ? get(slate.lineup_profiles, "teams", {}) : {};
	const coachingTeams = isObject(slate.coaching_profiles) ? get(slate.coaching_profiles, "teams", {}) : {};
	return {
		schema_version: HOBBY_SCHEMA,
		slate_date_eastern: day,
		generated_at_utc: generated,
		quality: {
			schedule: "official_nhl",
			team_form_covered: finalRows
				.flatMap((g) => ["away", "home"].map((side) => truthy(get(g.last10_form as Json, side, null))))
				.filter(Boolean).length,
			research_matchups_used: usedResearch,
			research_matchups_total: games.length,
			ready_research_matchups: finalRows.filter((g) => g.data_status === "ready").length,
			lineup_teams: Object.keys((lineupTeams as Json) ?? {}).length,
			coaching_teams: Object.keys((coachingTeams as Json) ?? {}).length,
			missing_optional_evidence_is_not_zero: true,
		},
		briefing: slate as MatchupFeed,
	};
}
