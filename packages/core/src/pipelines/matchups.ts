/**
 * Port of `src.matchups.main` orchestration: team assets, official deployment
 * (+ situational split), the matchup screen, and rolling all-situations
 * pressure. Supplemental sources are recorded as unavailable, never fatal.
 */
import { canonical } from "../collect.ts";
import { type DeploymentResult, gatherDeployment, slateTeams } from "../deployment.ts";
import { errorText } from "../errors.ts";
import { fetchText, type PipelineContext } from "../fetcher.ts";
import { buildMatchupFeed, parseGames, type UsageData } from "../matchups.ts";
import { SCORE_URL } from "../official-slate.ts";
import { buildRollingPressure } from "../rolling-pressure.ts";
import type { CollectorSnapshot, MatchupFeed } from "../schemas/derived.ts";
import { gatherSituational } from "../situational-toi.ts";
import { collectTeamAssets } from "../team-assets.ts";

const compact = (value: unknown) => JSON.stringify(value);

export async function buildMatchupResearch(
	ctx: PipelineContext,
	{
		snapshot,
		day,
		fullSlate,
		scoreboard,
	}: { snapshot: CollectorSnapshot; day: string; fullSlate: boolean; scoreboard?: unknown },
): Promise<MatchupFeed> {
	const now = ctx.now();
	const payload = scoreboard ?? JSON.parse(await fetchText(ctx, `${SCORE_URL}/${day}`, "nhl_score"));
	const games = parseGames(payload, day, now, { fullSlate });
	const codes = slateTeams(games);
	// Season always comes from the validated statistics, not calendar-year guessing.
	const season = snapshot.season.slice(0, 4);
	const assets = await collectTeamAssets(ctx, codes, season, day);
	ctx.log?.(`Team form/logo asset coverage: ${compact(assets.audit)}`);
	let usage: DeploymentResult | UsageData;
	try {
		// Each club contributes at most ten distinct prior games.
		const deployment = await gatherDeployment(
			ctx,
			snapshot,
			games,
			fullSlate ? { pauseMs: 250, maxGames: codes.length * 10 } : {},
		);
		usage = deployment;
		ctx.log?.(`Official player deployment coverage: ${compact(deployment.audit).slice(0, 1800)}`);
	} catch (error) {
		// Deployment is supplemental; a source outage cannot fabricate values or
		// invalidate an otherwise verified game/team snapshot.
		usage = { players: {}, audit: { status: "unavailable", error: errorText(error, 180) } };
		ctx.log?.(`Official player deployment unavailable: ${errorText(error, 180)}`);
	}
	if ("source" in usage && Object.keys(usage.players).length) {
		try {
			const splitAudit = await gatherSituational(ctx, snapshot, games, usage);
			usage.audit.situational = splitAudit;
			ctx.log?.(`5v5/PP deployment coverage: ${compact(splitAudit).slice(0, 2000)}`);
		} catch (error) {
			usage.audit.situational = { status: "unavailable", error: errorText(error, 160) };
			for (const record of Object.values(usage.players)) delete record._appearances;
		}
	}
	const result = buildMatchupFeed(snapshot, payload, day, now, { teamAssets: assets, usageData: usage, fullSlate });
	// Supplemental official all-situations totals. Fail closed if NHL boxscore
	// reconciliation cannot confirm a complete 5/10-game window.
	try {
		const pressure = await buildRollingPressure(ctx, codes, season, day);
		result.all_situations_pressure_audit = pressure.audit;
		for (const entry of result.games) {
			entry.all_situations_pressure = {
				away: pressure.teams[canonical(entry.game.away)] ?? null,
				home: pressure.teams[canonical(entry.game.home)] ?? null,
				source: pressure.source,
				as_of: pressure.as_of,
			};
		}
	} catch (error) {
		result.all_situations_pressure_audit = { status: "unavailable", error: errorText(error, 180) };
		ctx.log?.(`Official all-situations pressure unavailable: ${errorText(error, 180)}`);
	}
	if (fullSlate) result.source_snapshot_collected_at_utc = snapshot.audit.generated_at_utc;
	ctx.log?.(
		compact({
			date_et: day,
			games_upcoming: result.games_upcoming,
			with_ready_tactics: result.games.filter((g) => g.data_status === "ready").length,
		}),
	);
	return result;
}
