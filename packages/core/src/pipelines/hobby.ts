/**
 * Full-slate hobby research package (port of scripts/collect_hobby_slate.py
 * `main`): official schedule, prior-day snapshot, full-slate research,
 * official rosters, observed lineups, team assets, then the briefing.
 */
import { fetchAssets } from "../current-slate-review.ts";
import { errorText } from "../errors.ts";
import { fetchJson, fetchText, type PipelineContext } from "../fetcher.ts";
import { buildHobbyBriefing } from "../hobby-briefing.ts";
import { collectLineups } from "../observed-lineups.ts";
import { collectOfficialRosters } from "../official-rosters.ts";
import { officialGames, SCORE_URL } from "../official-slate.ts";
import type {
	CoachingLibrary,
	CollectorSnapshot,
	HobbyBriefing,
	LineupAudit,
	LineupProfiles,
	MatchupFeed,
	OfficialRoster,
	TeamAssets,
} from "../schemas/derived.ts";
import { NhlScoreSchema } from "../schemas/sources.ts";
import { collectTeamAssets } from "../team-assets.ts";
import { assertIsoDay, priorDay, seasonStartYear } from "../time.ts";
import { buildMatchupResearch } from "./matchups.ts";
import { buildSnapshot } from "./snapshot.ts";

export interface HobbySteps {
	buildSnapshot?: (
		ctx: PipelineContext,
		options: { season: string; asOf: string },
	) => Promise<{ snapshot: CollectorSnapshot }>;
	buildMatchupResearch?: (
		ctx: PipelineContext,
		options: { snapshot: CollectorSnapshot; day: string; fullSlate: boolean; scoreboard?: unknown },
	) => Promise<MatchupFeed>;
}

export interface HobbySlate {
	briefing: HobbyBriefing;
	snapshot: CollectorSnapshot | null;
	research: MatchupFeed | null;
	rosters: Record<string, OfficialRoster> | null;
	lineups: LineupProfiles | null;
	lineupAudit: LineupAudit | null;
	assets: TeamAssets | null;
	scoreboard: unknown;
}

export async function buildHobbySlate(
	ctx: PipelineContext,
	{
		day,
		coachingLibrary,
		steps = {},
	}: { day: string; coachingLibrary: CoachingLibrary | Record<string, unknown>; steps?: HobbySteps },
): Promise<HobbySlate> {
	assertIsoDay(day);
	const scoreUrl = `${SCORE_URL}/${day}`;
	const scoreboard = await fetchJson(ctx, scoreUrl, "nhl_score", NhlScoreSchema);
	const games = officialGames(scoreboard, day);
	let snapshot: CollectorSnapshot | null = null;
	let research: MatchupFeed | null = null;
	let rosters: Record<string, OfficialRoster> | null = null;
	let lineups: LineupProfiles | null = null;
	let lineupAudit: LineupAudit | null = null;
	let assets: TeamAssets | null = null;
	let current: unknown = scoreboard;
	if (games.length) {
		const season = String(seasonStartYear(day));
		// The collector can emit a usable partial snapshot and still fail its
		// coverage gate; only a thrown collection leaves no snapshot.
		try {
			snapshot = (await (steps.buildSnapshot ?? buildSnapshot)(ctx, { season, asOf: priorDay(day) })).snapshot;
		} catch (error) {
			ctx.log?.(`Prior-day source snapshot unavailable: ${errorText(error, 300)}`);
		}
		if (snapshot) {
			try {
				research = await (steps.buildMatchupResearch ?? buildMatchupResearch)(ctx, {
					snapshot,
					day,
					fullSlate: true,
					scoreboard,
				});
			} catch (error) {
				ctx.log?.(`Optional player and 5v5 research unavailable: ${errorText(error, 300)}`);
			}
		}
		const slate = { slate_date_eastern: day, games: games.map((game) => ({ game })) };
		rosters = await collectOfficialRosters(ctx, slate);
		[lineups, lineupAudit] = await collectLineups(
			slate,
			rosters,
			(url) => fetchText(ctx, url, url.includes("/teams/") ? "daily_hockey_team_lines" : "daily_hockey_game"),
			{ allowPartialUnits: true },
		);
		const teams = Object.fromEntries(games.flatMap((game) => [game.away, game.home]).map((code) => [code, {}]));
		assets = await fetchAssets(
			{ date_eastern: day, teams },
			{ collectOne: (codes, season, assetDay) => collectTeamAssets(ctx, codes, season, assetDay) },
		);
		// Refresh game states for the shortlist after potentially lengthy collection.
		current = await fetchJson(ctx, scoreUrl, "nhl_score", NhlScoreSchema);
	}
	const briefing = buildHobbyBriefing(day, current, {
		assets,
		research,
		lineups,
		strictHistory: true,
		coachingLibrary,
		now: ctx.now(),
	});
	return { briefing, snapshot, research, rosters, lineups, lineupAudit, assets, scoreboard: current };
}
