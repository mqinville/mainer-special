/**
 * Idempotent import of the frozen legacy `legacy-data/` files (the former
 * Python pipeline's committed `data/` history) so audit history continues in
 * Postgres. Re-running never duplicates rows: documents dedupe on their
 * natural keys, existing pregame archive days are never touched, and a
 * backtest report with identical content is not stored twice.
 *
 * Usage: bun run db:import [--data-dir legacy-data]
 */
import { readdir } from "node:fs/promises";
import { join, resolve } from "node:path";
import { auditGate } from "@mainer/core/audit";
import { errorText } from "@mainer/core/errors";
import { snapshotGate } from "@mainer/core/pipelines/snapshot";
import {
	AuditReportSchema,
	BacktestReportSchema,
	CoachingLibrarySchema,
	CollectorSnapshotSchema,
	MatchupFeedSchema,
	PregameArchiveSchema,
} from "@mainer/core/schemas/derived";
import type { z } from "zod";
import { createDb } from "./client.ts";
import {
	type Db,
	findBacktestReport,
	finishRun,
	insertPregameArchive,
	saveAuditReport,
	saveBacktestReport,
	saveCollectorSnapshot,
	saveMatchupResearch,
	saveSettlements,
	saveVerifiedFinalGames,
	startRun,
	upsertCoachingLibrary,
} from "./repo.ts";

/** Frozen copy of the legacy `data/` history, relative to the repo root. Never written again. */
export const DEFAULT_DATA_DIR = "legacy-data";
export const ARCHIVE_FILE = /^\d{4}-\d{2}-\d{2}\.json$/;
export const SETTLEMENT_NOTE =
	"Legacy backtest_results.json keeps only the last 150 settled entries; older settlements are not recoverable from it.";

/** Legacy file names, relative to the data directory. */
export const LEGACY_FILES = {
	snapshot: "latest.json",
	audit: "audit.json",
	matchups: "matchups.json",
	backtest: "backtest_results.json",
	coaching: "verified_coaching_library.json",
	archiveDir: "pregame_archive",
} as const;

/** Parsed JSON of `path`, validated; `null` when the file does not exist. */
export async function readLegacyJson<S extends z.ZodType>(schema: S, path: string): Promise<z.output<S> | null> {
	const file = Bun.file(path);
	if (!(await file.exists())) return null;
	const parsed = schema.safeParse(await file.json());
	if (!parsed.success)
		throw new Error(`${path}: ${parsed.error.issues.length} schema issue(s): ${parsed.error.message}`);
	return parsed.data;
}

/** Sorted `YYYY-MM-DD.json` archive files (the legacy reader's `????-??-??.json` glob). */
export async function legacyArchiveFiles(dataDir: string): Promise<string[]> {
	const folder = join(dataDir, LEGACY_FILES.archiveDir);
	let names: string[];
	try {
		names = await readdir(folder);
	} catch {
		return [];
	}
	return names
		.filter((name) => ARCHIVE_FILE.test(name))
		.sort()
		.map((name) => join(folder, name));
}

export interface ImportSummary {
	data_dir: string;
	missing: string[];
	snapshot: { id: number; as_of: string; publishable: boolean; failures: string[] } | null;
	audit: { snapshot_id: number; passed: boolean; failure: string | null } | { skipped: string } | null;
	matchups: { id: number; slate_day: string; promoted: boolean; reason?: string } | null;
	archives: { created: string[]; existing: string[] };
	backtest: {
		id: number;
		through_date: string;
		created: boolean;
		verified_final_games_new: number;
		settlements_saved: number;
		settlements_unmatched: number;
		note: string;
	} | null;
	coaching: { saved: number; skipped: { team: string; reason: string }[] } | null;
}

export async function importLegacy(db: Db, runId: string, dataDir: string): Promise<ImportSummary> {
	const path = (name: string) => join(dataDir, name);
	const summary: ImportSummary = {
		data_dir: dataDir,
		missing: [],
		snapshot: null,
		audit: null,
		matchups: null,
		archives: { created: [], existing: [] },
		backtest: null,
		coaching: null,
	};

	const snapshot = await readLegacyJson(CollectorSnapshotSchema, path(LEGACY_FILES.snapshot));
	let snapshotId: number | null = null;
	if (snapshot) {
		const gate = snapshotGate(snapshot);
		snapshotId = await saveCollectorSnapshot(db, runId, snapshot, gate);
		summary.snapshot = {
			id: snapshotId,
			as_of: snapshot.as_of,
			publishable: gate.publishable,
			failures: gate.failures,
		};
	} else summary.missing.push(LEGACY_FILES.snapshot);

	const audit = await readLegacyJson(AuditReportSchema, path(LEGACY_FILES.audit));
	if (!audit) summary.missing.push(LEGACY_FILES.audit);
	else if (snapshotId === null || !snapshot) summary.audit = { skipped: "no imported snapshot to attach the audit to" };
	else if (audit.snapshot_as_of !== snapshot.as_of) {
		summary.audit = { skipped: `audit is for ${audit.snapshot_as_of}, snapshot is ${snapshot.as_of}` };
	} else {
		const { passed, failure } = auditGate(audit);
		await saveAuditReport(db, snapshotId, { passed, failure, report: audit });
		summary.audit = { snapshot_id: snapshotId, passed, failure };
	}

	const feed = await readLegacyJson(MatchupFeedSchema, path(LEGACY_FILES.matchups));
	if (feed) {
		const result = await saveMatchupResearch(db, runId, feed, "pregame", { promote: true });
		summary.matchups = { slate_day: feed.slate_date_eastern, ...result };
	} else summary.missing.push(LEGACY_FILES.matchups);

	// Archives before settlements: settlements reference frozen candidates.
	for (const file of await legacyArchiveFiles(dataDir)) {
		const archive = await readLegacyJson(PregameArchiveSchema, file);
		if (!archive) continue;
		const { created } = await insertPregameArchive(db, archive);
		(created ? summary.archives.created : summary.archives.existing).push(archive.slate_date_eastern);
	}

	const backtest = await readLegacyJson(BacktestReportSchema, path(LEGACY_FILES.backtest));
	if (backtest) {
		const existing = await findBacktestReport(db, backtest);
		const id = existing ?? (await saveBacktestReport(db, runId, backtest));
		const newFinals = await saveVerifiedFinalGames(db, backtest.verified_final_game_ids ?? []);
		const settled = await saveSettlements(db, runId, backtest.through_date, backtest.entries);
		summary.backtest = {
			id,
			through_date: backtest.through_date,
			created: existing === null,
			verified_final_games_new: newFinals,
			settlements_saved: settled.saved,
			settlements_unmatched: settled.unmatched.length,
			note: SETTLEMENT_NOTE,
		};
	} else summary.missing.push(LEGACY_FILES.backtest);

	const library = await readLegacyJson(CoachingLibrarySchema, path(LEGACY_FILES.coaching));
	if (library) summary.coaching = await upsertCoachingLibrary(db, library);
	else summary.missing.push(LEGACY_FILES.coaching);

	return summary;
}

function dataDirArg(argv: string[]): string {
	const index = argv.indexOf("--data-dir");
	if (index === -1) return DEFAULT_DATA_DIR;
	const value = argv[index + 1];
	if (!value || value.startsWith("--")) throw new Error("--data-dir requires a path");
	return value;
}

async function main(): Promise<void> {
	const dataDir = resolve(dataDirArg(process.argv.slice(2)));
	const { db, sql } = createDb();
	let exitCode = 0;
	try {
		const runId = await startRun(db, { kind: "import", offline: true, args: { data_dir: dataDir } });
		try {
			const summary = await importLegacy(db, runId, dataDir);
			await finishRun(db, runId, { status: summary.missing.length ? "partial" : "succeeded", summary });
			console.log(
				JSON.stringify({ run_id: runId, status: summary.missing.length ? "partial" : "succeeded", ...summary }),
			);
		} catch (error) {
			await finishRun(db, runId, { status: "failed", error: errorText(error, 2000) });
			throw error;
		}
	} catch (error) {
		console.error(`Legacy import failed: ${errorText(error, 500)}`);
		exitCode = 1;
	} finally {
		await sql.end();
	}
	process.exit(exitCode);
}

if (import.meta.main) await main();
