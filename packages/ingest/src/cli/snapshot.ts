/**
 * Pipeline A up to research (legacy `src.collect` → `src.audit` → `src.matchups`):
 *   bun run ingest:snapshot [--season 2026] [--as-of YYYY-MM-DD] [--day YYYY-MM-DD] [--replay <fixtureDir>]
 * Exits 1 where the legacy workflow stopped: collector gate, audit gate, or a crash.
 */
import { parseArgs } from "node:util";
import { AuditAssertionError, auditGate, auditSnapshot } from "@mainer/core/audit";
import { SCORE_URL } from "@mainer/core/official-slate";
import { buildMatchupResearch } from "@mainer/core/pipelines/matchups";
import { buildSnapshot, snapshotGate } from "@mainer/core/pipelines/snapshot";
import type { AuditReport } from "@mainer/core/schemas/derived";
import { assertIsoDay, seasonStartYear, slateDay } from "@mainer/core/time";
import { saveAuditReport, saveCollectorSnapshot, saveMatchupResearch } from "@mainer/db/repo";
import { liveContext, loadEnv, replayIngestContext } from "../context.ts";
import {
	persistCapturedBoxscores,
	persistCapturedSituational,
	persistGames,
	persistSnapshotRecords,
} from "../persist.ts";
import { executeRun, promotionOutcome, type RunHandle, type RunOutcome } from "../run.ts";

async function snapshotRun(run: RunHandle, opts: { season: string; asOf: string; day: string }): Promise<RunOutcome> {
	const { db, runId, ingest, summary } = run;
	const { ctx } = ingest;
	const log = ctx.log ?? console.error;

	const { snapshot, records } = await buildSnapshot(ctx, { season: opts.season, asOf: opts.asOf });
	const gate = snapshotGate(snapshot);
	Object.assign(summary, {
		player_count: snapshot.players.length,
		skater_rows: snapshot.audit.skater_rows,
		money_teams_ok: gate.moneyTeamsOk,
		warnings: snapshot.audit.warnings.length,
		as_of: snapshot.as_of,
		publishable: gate.publishable,
	});
	const snapshotId = await saveCollectorSnapshot(db, runId, snapshot, gate);
	const fetchIds = await run.flushFetches();
	summary.normalized = await persistSnapshotRecords(db, records, {
		season: snapshot.season,
		teamSourceUrl: (team) => snapshot.audit.team_5v5_sources[team]?.url ?? null,
		fetchIds,
	});

	const failed = Object.entries(snapshot.audit.team_5v5_sources).flatMap(([team, meta]) =>
		meta.status === "ok" ? [] : [[team, meta.error] as const],
	);
	if (failed.length) {
		console.error("MoneyPuck source diagnostics (one error per team):");
		for (const [team, reason] of failed) console.error(`  ${team}: ${reason}`);
	}
	if (!gate.publishable) return { status: "failed", error: gate.failures[0] };

	let report: AuditReport | null = null;
	let audit: { passed: boolean; failure: string | null };
	try {
		report = auditSnapshot(snapshot);
		audit = auditGate(report);
		log(`Mainer data-quality report: ${JSON.stringify(report)}`);
	} catch (error) {
		if (!(error instanceof AuditAssertionError)) throw error;
		audit = { passed: false, failure: `${error.name}: ${error.message}` };
	}
	await saveAuditReport(db, snapshotId, { ...audit, report });
	summary.audit_passed = audit.passed;
	if (!audit.passed) return { status: "failed", error: audit.failure };

	const feed = await buildMatchupResearch(ctx, { snapshot, day: opts.day, fullSlate: false });
	Object.assign(summary, {
		date_et: opts.day,
		games_upcoming: feed.games_upcoming,
		with_ready_tactics: feed.games.filter((g) => g.data_status === "ready").length,
	});
	const promotion = await promotionOutcome(
		() => saveMatchupResearch(db, runId, feed, "pregame", { promote: true }),
		log,
	);
	summary.research_promoted = promotion.promoted;

	const ids = await run.flushFetches();
	const scoreUrl = `${SCORE_URL}/${opts.day}`;
	const scoreBody = ingest.recorder.body(scoreUrl, "nhl_score");
	if (scoreBody) {
		summary.games = await persistGames(
			db,
			JSON.parse(new TextDecoder().decode(scoreBody)),
			opts.day,
			ctx.now().toISOString(),
			ids.get(scoreUrl) ?? null,
		);
	}
	summary.boxscores = await persistCapturedBoxscores(db, ingest.recorder, ids);
	summary.situational_rows = await persistCapturedSituational(db, ingest.recorder, ids);
	return { status: promotion.promoted ? "succeeded" : "partial" };
}

try {
	const { values } = parseArgs({
		options: {
			season: { type: "string" },
			"as-of": { type: "string" },
			day: { type: "string" },
			replay: { type: "string" },
		},
		strict: true,
	});

	const env = loadEnv();
	const ingest = values.replay ? replayIngestContext(values.replay) : liveContext({ githubToken: env.GITHUB_TOKEN });
	const day = values.day ? assertIsoDay(values.day) : slateDay(ingest.ctx.now());
	const asOf = values["as-of"] ? assertIsoDay(values["as-of"]) : day;
	const season = values.season ?? String(seasonStartYear(day));
	if (!/^\d{4}$/.test(season))
		throw new Error(`Invalid --season ${JSON.stringify(season)}: expected a start year like 2026`);
	process.exitCode = await executeRun({
		kind: "snapshot",
		slateDay: day,
		args: { season, as_of: asOf, day, replay: values.replay ?? null },
		databaseUrl: env.DATABASE_URL,
		ingest,
		body: (run) => snapshotRun(run, { season, asOf, day }),
	});
} catch (error) {
	console.error(error instanceof Error ? error.message : String(error));
	process.exitCode = 1;
}
