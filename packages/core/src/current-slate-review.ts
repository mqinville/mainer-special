/**
 * Turn a date-scoped official slate probe into an unpublished, incomplete
 * matchup slate (port of scripts/build_current_slate_review.py). Never infers
 * skater opportunities, PP/PK units, 5v5 pressure or coaching systems.
 */
import { ValueError } from "./errors.ts";
import { mapPool } from "./fetcher.ts";
import { MATCHUPS_SCHEMA, type MatchupFeed, type MatchupGame, type TeamAssets } from "./schemas/derived.ts";
import { assertIsoDay, utcIso } from "./time.ts";

type Json = Record<string, unknown>;
const isObject = (value: unknown): value is Json =>
	typeof value === "object" && value !== null && !Array.isArray(value);

/** One club's official form/logo collection (team_assets.collect for a single code). */
export type CollectOne = (codes: string[], season: string, day: string) => Promise<TeamAssets> | TeamAssets;

const emptyAssets = (): TeamAssets => ({
	teams: {},
	logo_assets: {},
	audit: { form_ok: [], form_missing: {}, logos_ok: [], logos_missing: {} },
});

/**
 * Official NHL schedule/form and logo artwork per club with bounded fanout.
 * A failing club never aborts another club's data. Results merge in sorted
 * club order (Python merged in completion order), so audit lists are sorted.
 */
export async function fetchAssets(
	report: { date_eastern: string; teams: Record<string, unknown> },
	{ collectOne }: { collectOne: CollectOne },
): Promise<TeamAssets> {
	const day = assertIsoDay(report.date_eastern);
	// A calendar-year rollover occurs during the NHL season.
	const year = Number(day.slice(5, 7)) >= 8 ? Number(day.slice(0, 4)) : Number(day.slice(0, 4)) - 1;
	const teams = Object.keys(report.teams).sort();
	const output = emptyAssets();
	const loaded = await mapPool(teams, 6, async (code) => {
		try {
			return [code, await collectOne([code], String(year), day)] as const;
		} catch {
			return null;
		}
	});
	for (const item of loaded) {
		if (!item) continue;
		const [code, result] = item;
		for (const key of ["teams", "logo_assets"] as const) {
			const part = (result as Json)[key];
			if (isObject(part) && Object.hasOwn(part, code)) (output[key] as Json)[code] = part[code];
		}
		const audit = (result as Json).audit;
		for (const key of ["form_ok", "form_missing", "logos_ok", "logos_missing"] as const) {
			const part = isObject(audit) ? audit[key] : undefined;
			const target = output.audit[key];
			if (Array.isArray(target) && Array.isArray(part)) target.push(...part);
			else if (!Array.isArray(target) && isObject(part)) Object.assign(target, part);
		}
	}
	for (const code of teams) {
		if (!Object.hasOwn(output.teams, code) && !Object.hasOwn(output.audit.form_missing, code)) {
			output.audit.form_missing[code] = "Official source unavailable";
		}
		if (!Object.hasOwn(output.logo_assets, code) && !Object.hasOwn(output.audit.logos_missing, code)) {
			output.audit.logos_missing[code] = "Official artwork unavailable";
		}
	}
	return output;
}

/** Python `==` between JSON scalars where bools compare as 0/1. */
const pyNumEq = (a: unknown, b: number) => (typeof a === "boolean" ? Number(a) : a) === b;

/**
 * An all-matchups slate with no fabricated analysis: review-only, never
 * publishable. `generatedAt` defaults to the current UTC instant ("Z" form).
 */
export function buildCurrentSlateReview(
	report: Json,
	{ generatedAt, assets }: { generatedAt?: string | null; assets?: TeamAssets | null } = {},
): MatchupFeed {
	if (!isObject(report) || report.schema !== "mainer-current-slate-source-probe-v1") {
		throw new ValueError("Current-slate probe schema required");
	}
	const day = report.date_eastern;
	const games = report.matchups;
	if (typeof day !== "string" || !Array.isArray(games) || !games.length) {
		throw new ValueError("Dated official NHL matchups missing");
	}
	if (report.publication_ready !== false) throw new ValueError("Review must be explicitly nonpublishing");
	if (!pyNumEq(report.games, games.length)) throw new ValueError("Official game count mismatch");
	if (!isObject(report.teams)) throw new ValueError("Source coverage teams missing");
	const coverage = report.teams;
	const source = assets && Object.keys(assets).length ? assets : emptyAssets();
	const stamp = generatedAt || utcIso(new Date()).replace("+00:00", "Z");
	const knownIds = new Set<string>();
	const knownTeams = new Set<string>();
	const slate: MatchupGame[] = [];
	for (const game of games) {
		if (!isObject(game)) throw new ValueError("Malformed NHL matchup");
		const ident = game.id ? String(game.id) : "";
		const { away, home } = game;
		if (!/^\d+$/.test(ident) || ident.length !== 10 || knownIds.has(ident)) {
			throw new ValueError("Invalid or duplicate NHL game ID");
		}
		if (
			typeof away !== "string" ||
			typeof home !== "string" ||
			!away ||
			!home ||
			away === home ||
			knownTeams.has(away) ||
			knownTeams.has(home)
		) {
			throw new ValueError("Invalid or duplicated matchup clubs");
		}
		if (!Object.hasOwn(coverage, away) || !Object.hasOwn(coverage, home)) {
			throw new ValueError("A matchup club has no coverage-status record");
		}
		const start = game.start_utc;
		if (typeof start !== "string" || !start) throw new ValueError("Official NHL game start missing");
		knownIds.add(ident);
		knownTeams.add(away);
		knownTeams.add(home);
		slate.push({
			game: { id: ident, away, home, start_utc: start, game_state: (game.game_state || "unknown") as string },
			data_status: "incomplete",
			away_team: {},
			home_team: {},
			player_opportunities: { [away]: [], [home]: [] },
			tactical_signals: { away_attacking_home: [], home_attacking_away: [] },
			last10_form: {
				away: Object.hasOwn(source.teams, away) ? source.teams[away] : [],
				home: Object.hasOwn(source.teams, home) ? source.teams[home] : [],
			},
			team_logos: {
				away: Object.hasOwn(source.logo_assets, away) ? source.logo_assets[away] : null,
				home: Object.hasOwn(source.logo_assets, home) ? source.logo_assets[home] : null,
			},
			matchup_assessment: {
				status: "insufficient_data",
				lean: null,
				notes: [],
				limitations: "Current review has no verified 5v5 matchup profile.",
			},
			review_interest: {
				level: "unavailable",
				label: "Research not yet verified",
				reasons: ["No independently verified player/matchup assessment"],
			},
		});
	}
	if (!pyNumEq(report.teams_expected, knownTeams.size)) throw new ValueError("Official club count mismatch");
	const coverageTeams = Object.keys(coverage);
	if (coverageTeams.length !== knownTeams.size || coverageTeams.some((team) => !knownTeams.has(team))) {
		throw new ValueError("Coverage club identities do not match slate");
	}
	return {
		schema_version: MATCHUPS_SCHEMA,
		slate_date_eastern: day,
		data_snapshot_as_of: day,
		generated_at_utc: stamp,
		games_upcoming: slate.length,
		games: slate,
		slate_shortlist: [],
		review_only: true,
		publication_ready: false,
		source_status: "incomplete_current_slate_coverage",
		source_url: Object.hasOwn(report, "official_scoreboard") ? (report.official_scoreboard as string | null) : null,
		team_asset_audit: source.audit,
	};
}
