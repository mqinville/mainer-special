/**
 * Prospective audit (legacy `src.backtest`): freeze the day's first pregame
 * shortlist (insert-only; first freeze wins) and settle earlier days against
 * official final boxscores.
 *   bun run ingest:backtest [--day YYYY-MM-DD] [--replay <fixtureDir>]
 */
import { parseArgs } from "node:util";
import { runBacktest } from "@mainer/core/pipelines/backtest";
import { assertIsoDay, slateDay } from "@mainer/core/time";
import {
	getCurrentResearch,
	getSnapshotByAsOf,
	insertPregameArchive,
	loadPregameArchives,
	loadVerifiedFinalGameIds,
	saveBacktestReport,
	saveSettlements,
	saveVerifiedFinalGames,
} from "@mainer/db/repo";
import { liveContext, loadEnv, replayIngestContext } from "../context.ts";
import { persistCapturedBoxscores } from "../persist.ts";
import { executeRun, type RunHandle, type RunOutcome } from "../run.ts";

async function backtestRun(run: RunHandle, day: string): Promise<RunOutcome> {
	const { db, runId, ingest, summary } = run;
	const feed = await getCurrentResearch(db, day, "pregame");
	if (!feed) {
		return { status: "failed", error: `No promoted pregame research stored for ${day}; run ingest:snapshot first` };
	}
	const snapshot = await getSnapshotByAsOf(db, feed.data_snapshot_as_of);
	if (!snapshot) {
		return {
			status: "failed",
			error: `No collector snapshot stored for as-of ${feed.data_snapshot_as_of} (research for ${day})`,
		};
	}
	const archives = await loadPregameArchives(db);
	const priorVerifiedFinalIds = await loadVerifiedFinalGameIds(db);
	const result = await runBacktest(ingest.ctx, { feed, snapshot, archives, priorVerifiedFinalIds });

	const inserted = result.created ? await insertPregameArchive(db, result.created) : { created: false };
	const settled = await saveSettlements(db, runId, result.report.through_date, result.results);
	await saveBacktestReport(db, runId, result.report);
	await saveVerifiedFinalGames(db, result.verifiedFinalIds);
	const ids = await run.flushFetches();
	const boxscores = await persistCapturedBoxscores(db, ingest.recorder, ids);
	Object.assign(summary, {
		new_archive: inserted.created && result.created ? result.created.slate_date_eastern : null,
		archive_days: result.archives.length,
		resolved: result.report.summary.resolved,
		pending: result.report.summary.pending,
		unverified: result.report.summary.unverified,
		settlements_saved: settled.saved,
		settlements_unmatched: settled.unmatched.length,
		boxscores,
	});
	return { status: "succeeded" };
}

try {
	const { values } = parseArgs({
		options: {
			day: { type: "string" },
			replay: { type: "string" },
		},
		strict: true,
	});

	const env = loadEnv();
	const ingest = values.replay ? replayIngestContext(values.replay) : liveContext({ githubToken: env.GITHUB_TOKEN });
	const day = values.day ? assertIsoDay(values.day) : slateDay(ingest.ctx.now());
	process.exitCode = await executeRun({
		kind: "backtest",
		slateDay: day,
		args: { day, replay: values.replay ?? null },
		databaseUrl: env.DATABASE_URL,
		ingest,
		body: (run) => backtestRun(run, day),
	});
} catch (error) {
	console.error(error instanceof Error ? error.message : String(error));
	process.exitCode = 1;
}
