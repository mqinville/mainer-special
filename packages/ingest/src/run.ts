/**
 * Shared CLI lifecycle: one `ingest_runs` row per execution, provenance flushed
 * to `source_fetches` (also on failure), a one-line JSON summary on stdout and
 * the failure reason on stderr. Returns the process exit code.
 */
import { errorText, typedErrorText } from "@mainer/core/errors";
import { assertIsoDay, slateDay } from "@mainer/core/time";
import { createDb } from "@mainer/db/client";
import { type Db, finishRun, nondegradingRefusal, type RunKind, recordFetches, startRun } from "@mainer/db/repo";
import { type IngestContext, type IngestEnv, liveContext, loadEnv, replayIngestContext } from "./context.ts";

/** CLI setup shared by every ingest command: validated env, live or `--replay` context, `--day` (default: Eastern today). */
export function cliSetup(values: { day?: string; replay?: string }): {
	env: IngestEnv;
	ingest: IngestContext;
	day: string;
} {
	const env = loadEnv();
	const ingest = values.replay ? replayIngestContext(values.replay) : liveContext({ githubToken: env.GITHUB_TOKEN });
	const day = values.day ? assertIsoDay(values.day) : slateDay(ingest.ctx.now());
	return { env, ingest, day };
}

/** Runs a CLI entry point: its return value is the exit code; a setup error is printed and exits 1. */
export async function runCli(main: () => Promise<number>): Promise<void> {
	try {
		process.exitCode = await main();
	} catch (error) {
		console.error(errorText(error, Number.POSITIVE_INFINITY));
		process.exitCode = 1;
	}
}

export type FinalStatus = "succeeded" | "partial" | "failed";

export interface RunOutcome {
	status: FinalStatus;
	/** Legacy SystemExit message (printed to stderr, stored as the run error). */
	error?: string | null;
}

export interface RunHandle {
	db: Db;
	runId: string;
	ingest: IngestContext;
	/** Mutable run summary; printed and stored when the run finishes. */
	summary: Record<string, unknown>;
	/** Writes provenance recorded so far; returns url → latest source_fetches id (cumulative). */
	flushFetches(): Promise<ReadonlyMap<string, number>>;
}

/** A promotion refused by the non-degrading rule, thrown or returned, becomes a logged "kept" outcome. */
export async function promotionOutcome(
	attempt: () => Promise<{ id: number; promoted: boolean; reason?: string }>,
	log: (line: string) => void,
): Promise<{ id: number | null; promoted: boolean; reason: string | null }> {
	try {
		const result = await attempt();
		if (!result.promoted) log(`kept existing richer research: ${result.reason ?? "promotion refused"}`);
		return { id: result.id, promoted: result.promoted, reason: result.reason ?? null };
	} catch (error) {
		const refusal = nondegradingRefusal(error);
		if (refusal === null) throw error;
		log(`kept existing richer research: ${refusal}`);
		return { id: null, promoted: false, reason: refusal };
	}
}

export async function executeRun(options: {
	kind: RunKind;
	slateDay: string;
	args: Record<string, unknown>;
	databaseUrl: string;
	ingest: IngestContext;
	body: (run: RunHandle) => Promise<RunOutcome>;
}): Promise<number> {
	const { ingest } = options;
	const { db, sql } = createDb(options.databaseUrl);
	try {
		const runId = await startRun(db, {
			kind: options.kind,
			slateDay: options.slateDay,
			offline: ingest.offline,
			args: options.args,
		});
		const fetchIds = new Map<string, number>();
		const handle: RunHandle = {
			db,
			runId,
			ingest,
			summary: {},
			async flushFetches() {
				const rows = ingest.recorder.drain();
				if (rows.length) for (const [url, id] of await recordFetches(db, runId, rows)) fetchIds.set(url, id);
				return fetchIds;
			},
		};
		let outcome: RunOutcome;
		try {
			outcome = await options.body(handle);
		} catch (error) {
			outcome = { status: "failed", error: typedErrorText(error, 1000) };
		}
		try {
			await handle.flushFetches();
		} catch (error) {
			outcome = { status: "failed", error: `Provenance write failed: ${typedErrorText(error, 500)}` };
		}
		handle.summary.fetches = ingest.recorder.records.length;
		if (ingest.offline) handle.summary.replay_misses = ingest.misses.length;
		await finishRun(db, runId, { status: outcome.status, summary: handle.summary, error: outcome.error ?? null });
		console.log(JSON.stringify({ ...handle.summary, run_id: runId, status: outcome.status }));
		if (outcome.error) console.error(outcome.error);
		return outcome.status === "failed" ? 1 : 0;
	} catch (error) {
		console.error(typedErrorText(error, 1000));
		return 1;
	} finally {
		await sql.end({ timeout: 5 });
	}
}
