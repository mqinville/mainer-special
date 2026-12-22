/**
 * Data access over the normalized schema. Every JSONB document is validated
 * with its Zod contract on write AND on read, so a stored payload whose
 * schema_version or shape drifted is refused instead of silently served.
 *
 * Functions accept the client or a transaction (`Db`). `insertPregameArchive`
 * writes the archive day and its candidates in one transaction: the candidates
 * trigger only accepts rows inserted alongside their archive (migration 0002).
 */
import { ValueError } from "@mainer/core/errors";
import { coverageKeys } from "@mainer/core/hobby-coverage";
import {
	type AuditReport,
	AuditReportSchema,
	type BacktestReport,
	BacktestReportSchema,
	type CoachingLibrary,
	CoachingLibrarySchema,
	type CollectorSnapshot,
	CollectorSnapshotSchema,
	type HobbyBriefing,
	HobbyBriefingSchema,
	type MatchupFeed,
	MatchupFeedSchema,
	type PregameArchive,
	PregameArchiveSchema,
	type SettledEntry,
	SettledEntrySchema,
} from "@mainer/core/schemas/derived";
import { assertIsoDay } from "@mainer/core/time";
import { and, asc, desc, eq, inArray, sql } from "drizzle-orm";
import type { PgDatabase } from "drizzle-orm/pg-core";
import type { PostgresJsQueryResultHKT } from "drizzle-orm/postgres-js";
import { z } from "zod";
import type * as schema from "./schema.ts";
import {
	auditReports,
	backtestReports,
	coachingReviews,
	collectorSnapshots,
	type fetchStatus,
	hobbyBriefings,
	ingestRuns,
	matchupResearch,
	pregameArchive,
	pregameCandidates,
	researchCurrent,
	type runKind,
	type runStatus,
	settlements,
	sourceFetches,
	type sourceKind,
	verifiedFinalGames,
} from "./schema.ts";

/** The client from `createDb` or a transaction handle. */
export type Db = PgDatabase<PostgresJsQueryResultHKT, typeof schema>;

export type RunKind = (typeof runKind.enumValues)[number];
export type RunStatus = (typeof runStatus.enumValues)[number];
export type FetchSourceKind = (typeof sourceKind.enumValues)[number];
export type FetchStatus = (typeof fetchStatus.enumValues)[number];
export type ResearchMode = "pregame" | "full_slate";
export type ResearchKind = "pregame" | "hobby";

/** Promotion outcome: `reason` explains a refused promotion. */
export interface PromotionResult {
	id: number;
	promoted: boolean;
	reason?: string;
}

function validate<S extends z.ZodType>(schema: S, value: unknown, what: string): z.output<S> {
	const result = schema.safeParse(value);
	if (!result.success) throw new ValueError(`Invalid ${what}: ${z.prettifyError(result.error)}`);
	return result.data;
}

/** Postgres error (SQLSTATE `code`) anywhere in the cause chain (drizzle wraps driver errors). */
function postgresError(error: unknown): { code: string; message: string } | null {
	let current: unknown = error;
	for (let depth = 0; current && depth < 5; depth += 1) {
		if (typeof current === "object" && "code" in current && typeof current.code === "string") {
			const message = "message" in current && typeof current.message === "string" ? current.message : "";
			return { code: current.code, message };
		}
		current = typeof current === "object" && "cause" in current ? current.cause : null;
	}
	return null;
}

const CHECK_VIOLATION = "23514";
const KEEPING_STORED_RESEARCH = "Keeping stored research";

/** The non-degrading trigger's refusal, or null for any other error. */
export function nondegradingRefusal(error: unknown): string | null {
	const pg = postgresError(error);
	return pg && pg.code === CHECK_VIOLATION && pg.message.startsWith(KEEPING_STORED_RESEARCH) ? pg.message : null;
}

// ---------------------------------------------------------------- runs + provenance

export async function startRun(
	db: Db,
	run: { kind: RunKind; slateDay?: string | null; offline: boolean; args: unknown },
): Promise<string> {
	const [row] = await db
		.insert(ingestRuns)
		.values({
			kind: run.kind,
			slateDay: run.slateDay == null ? null : assertIsoDay(run.slateDay),
			offline: run.offline,
			args: run.args ?? {},
		})
		.returning({ id: ingestRuns.id });
	return row.id;
}

export async function finishRun(
	db: Db,
	runId: string,
	result: { status: Exclude<RunStatus, "running">; summary?: unknown; error?: string | null },
): Promise<void> {
	await db
		.update(ingestRuns)
		.set({
			status: result.status,
			summary: result.summary ?? null,
			error: result.error ?? null,
			finishedAt: sql`now()`,
		})
		.where(eq(ingestRuns.id, runId));
}

export interface FetchRecord {
	url: string;
	sourceKind: FetchSourceKind;
	retrievedAt: string;
	httpStatus: number | null;
	status: FetchStatus;
	sha256: string | null;
	bytes: number | null;
	releaseDate: string | null;
	latestGameDate: string | null;
	error: string | null;
}

const FETCH_CHUNK = 1000;

/** Inserts every fetch; returns url → id of the latest row (by retrievedAt, then insertion order). */
export async function recordFetches(db: Db, runId: string, rows: FetchRecord[]): Promise<Map<string, number>> {
	const latest = new Map<string, { id: number; at: number }>();
	for (let start = 0; start < rows.length; start += FETCH_CHUNK) {
		const chunk = rows.slice(start, start + FETCH_CHUNK);
		const inserted = await db
			.insert(sourceFetches)
			.values(chunk.map((row) => ({ ...row, runId })))
			.returning({ id: sourceFetches.id });
		inserted.forEach(({ id }, index) => {
			const at = Date.parse(chunk[index].retrievedAt);
			const seen = latest.get(chunk[index].url);
			if (!seen || at >= seen.at) latest.set(chunk[index].url, { id, at });
		});
	}
	return new Map([...latest].map(([url, { id }]) => [url, id]));
}

// ---------------------------------------------------------------- collector snapshots + audit

export interface SnapshotGateColumns {
	publishable: boolean;
	moneyTeamsOk: number;
	playerCount: number;
}

export function snapshotRow(snapshot: CollectorSnapshot, gate: SnapshotGateColumns) {
	const payload = validate(CollectorSnapshotSchema, snapshot, "collector snapshot");
	return {
		asOf: payload.as_of,
		season: payload.season,
		generatedAt: payload.audit.generated_at_utc,
		schemaVersion: payload.schema_version,
		moneyTeamsOk: gate.moneyTeamsOk,
		playerCount: gate.playerCount,
		publishable: gate.publishable,
		payload,
	};
}

/** Idempotent on (as_of, generated_at): a re-save returns the stored row's id. */
export async function saveCollectorSnapshot(
	db: Db,
	runId: string | null,
	snapshot: CollectorSnapshot,
	gate: SnapshotGateColumns,
): Promise<number> {
	const row = snapshotRow(snapshot, gate);
	const [inserted] = await db
		.insert(collectorSnapshots)
		.values({ ...row, runId })
		.onConflictDoNothing({ target: [collectorSnapshots.asOf, collectorSnapshots.generatedAt] })
		.returning({ id: collectorSnapshots.id });
	if (inserted) return inserted.id;
	const [existing] = await db
		.select({ id: collectorSnapshots.id })
		.from(collectorSnapshots)
		.where(and(eq(collectorSnapshots.asOf, row.asOf), eq(collectorSnapshots.generatedAt, row.generatedAt)));
	return existing.id;
}

/** Latest generated snapshot for an as-of day. */
export async function getSnapshotByAsOf(db: Db, asOf: string): Promise<CollectorSnapshot | null> {
	const [row] = await db
		.select({ payload: collectorSnapshots.payload })
		.from(collectorSnapshots)
		.where(eq(collectorSnapshots.asOf, assertIsoDay(asOf)))
		.orderBy(desc(collectorSnapshots.generatedAt), desc(collectorSnapshots.id))
		.limit(1);
	return row ? validate(CollectorSnapshotSchema, row.payload, `stored collector snapshot ${asOf}`) : null;
}

/** One audit per snapshot; a re-save replaces the verdict (the audit is deterministic). */
export async function saveAuditReport(
	db: Db,
	snapshotId: number,
	audit: { passed: boolean; failure: string | null; report: AuditReport | null },
): Promise<void> {
	const payload = audit.report === null ? null : validate(AuditReportSchema, audit.report, "audit report");
	await db
		.insert(auditReports)
		.values({ snapshotId, passed: audit.passed, failure: audit.failure, payload })
		.onConflictDoUpdate({
			target: auditReports.snapshotId,
			set: { passed: audit.passed, failure: audit.failure, payload },
		});
}

// ---------------------------------------------------------------- research documents + promotion

export function researchRow(feed: MatchupFeed, mode: ResearchMode) {
	const payload = validate(MatchupFeedSchema, feed, "matchup research");
	return {
		slateDay: payload.slate_date_eastern,
		mode,
		generatedAt: payload.generated_at_utc,
		schemaVersion: payload.schema_version,
		snapshotAsOf: payload.data_snapshot_as_of,
		gameCount: payload.games.length,
		readyGames: payload.games.filter((game) => game.data_status === "ready").length,
		coverageKeys: coverageKeys({ briefing: payload }),
		payload,
	};
}

export function hobbyRow(briefing: HobbyBriefing) {
	const payload = validate(HobbyBriefingSchema, briefing, "hobby briefing");
	return {
		slateDay: payload.slate_date_eastern,
		generatedAt: payload.generated_at_utc,
		schemaVersion: payload.schema_version,
		quality: payload.quality,
		coverageKeys: coverageKeys({ briefing: payload.briefing }),
		payload,
	};
}

/**
 * Serve `documentId` for (day, kind) unless that would lose stored coverage
 * (DB trigger, SQLSTATE 23514) or replace a newer document with an older one.
 */
async function promote(
	db: Db,
	day: string,
	kind: ResearchKind,
	documentId: number,
	keys: string[],
): Promise<{ promoted: boolean; reason?: string }> {
	const generatedOf = (ref: string) =>
		kind === "pregame"
			? sql.raw(`(SELECT d.generated_at FROM matchup_research d WHERE d.id = ${ref})`)
			: sql.raw(`(SELECT d.generated_at FROM hobby_briefings d WHERE d.id = ${ref})`);
	try {
		const rows = await db
			.insert(researchCurrent)
			.values({ slateDay: day, kind, documentId, coverageKeys: keys })
			.onConflictDoUpdate({
				target: [researchCurrent.slateDay, researchCurrent.kind],
				set: { documentId: sql`excluded.document_id`, coverageKeys: sql`excluded.coverage_keys` },
				setWhere: sql`${generatedOf("research_current.document_id")} <= ${generatedOf("excluded.document_id")}`,
			})
			.returning({ documentId: researchCurrent.documentId });
		if (rows.length) return { promoted: true };
		return { promoted: false, reason: `Keeping stored research for ${day} (${kind}): it is newer than the candidate` };
	} catch (error) {
		const refusal = nondegradingRefusal(error);
		if (refusal === null) throw error;
		return { promoted: false, reason: refusal };
	}
}

/** Stores the document (idempotent on day+mode+generated_at); `promote` serves it as the day's pregame research. */
export async function saveMatchupResearch(
	db: Db,
	runId: string | null,
	feed: MatchupFeed,
	mode: ResearchMode,
	options: { promote: boolean },
): Promise<PromotionResult> {
	if (options.promote && mode !== "pregame") {
		throw new ValueError("Only pregame matchup research can be promoted as current research");
	}
	const row = researchRow(feed, mode);
	const [inserted] = await db
		.insert(matchupResearch)
		.values({ ...row, runId })
		.onConflictDoNothing({ target: [matchupResearch.slateDay, matchupResearch.mode, matchupResearch.generatedAt] })
		.returning({ id: matchupResearch.id });
	const id =
		inserted?.id ??
		(
			await db
				.select({ id: matchupResearch.id })
				.from(matchupResearch)
				.where(
					and(
						eq(matchupResearch.slateDay, row.slateDay),
						eq(matchupResearch.mode, mode),
						eq(matchupResearch.generatedAt, row.generatedAt),
					),
				)
		)[0].id;
	if (!options.promote) return { id, promoted: false };
	return { id, ...(await promote(db, row.slateDay, "pregame", id, row.coverageKeys)) };
}

/** Every assembled briefing is kept; it becomes the served hobby briefing only if non-degrading. */
export async function saveHobbyBriefing(
	db: Db,
	runId: string | null,
	briefing: HobbyBriefing,
): Promise<PromotionResult> {
	const row = hobbyRow(briefing);
	const [inserted] = await db
		.insert(hobbyBriefings)
		.values({ ...row, runId })
		.onConflictDoNothing({ target: [hobbyBriefings.slateDay, hobbyBriefings.generatedAt] })
		.returning({ id: hobbyBriefings.id });
	const id =
		inserted?.id ??
		(
			await db
				.select({ id: hobbyBriefings.id })
				.from(hobbyBriefings)
				.where(and(eq(hobbyBriefings.slateDay, row.slateDay), eq(hobbyBriefings.generatedAt, row.generatedAt)))
		)[0].id;
	return { id, ...(await promote(db, row.slateDay, "hobby", id, row.coverageKeys)) };
}

export function getCurrentResearch(db: Db, day: string, kind: "pregame"): Promise<MatchupFeed | null>;
export function getCurrentResearch(db: Db, day: string, kind: "hobby"): Promise<HobbyBriefing | null>;
export function getCurrentResearch(
	db: Db,
	day: string,
	kind: ResearchKind,
): Promise<MatchupFeed | HobbyBriefing | null>;
export async function getCurrentResearch(
	db: Db,
	day: string,
	kind: ResearchKind,
): Promise<MatchupFeed | HobbyBriefing | null> {
	const current = and(eq(researchCurrent.slateDay, assertIsoDay(day)), eq(researchCurrent.kind, kind));
	if (kind === "pregame") {
		const [row] = await db
			.select({ payload: matchupResearch.payload })
			.from(researchCurrent)
			.innerJoin(matchupResearch, eq(matchupResearch.id, researchCurrent.documentId))
			.where(current);
		return row ? validate(MatchupFeedSchema, row.payload, `stored pregame research ${day}`) : null;
	}
	const [row] = await db
		.select({ payload: hobbyBriefings.payload })
		.from(researchCurrent)
		.innerJoin(hobbyBriefings, eq(hobbyBriefings.id, researchCurrent.documentId))
		.where(current);
	return row ? validate(HobbyBriefingSchema, row.payload, `stored hobby briefing ${day}`) : null;
}

// ---------------------------------------------------------------- pregame archive (immutable)

/** Documents carry game ids as text, the tables as bigint; anything but a plain number is refused. */
export function gameIdNumber(value: string): number {
	const id = /^\d+$/.test(value) ? Number(value) : Number.NaN;
	if (!Number.isSafeInteger(id)) throw new ValueError(`Invalid NHL game id: ${JSON.stringify(value)}`);
	return id;
}

export function archiveRows(archive: PregameArchive) {
	const payload = validate(PregameArchiveSchema, archive, "pregame archive");
	const day = payload.slate_date_eastern;
	return {
		archive: {
			slateDay: day,
			schemaVersion: payload.schema_version,
			capturedAt: payload.captured_at_utc,
			dataSnapshotAsOf: payload.data_snapshot_as_of,
			method: payload.method,
			rules: payload.rules,
			payload,
		},
		candidates: payload.candidates.map((candidate, ordinal) => ({
			slateDay: day,
			ordinal,
			gameId: gameIdNumber(candidate.game_id),
			startUtc: candidate.start_utc,
			team: candidate.team,
			awayTeam: candidate.away,
			homeTeam: candidate.home,
			player: candidate.player,
			sourcePlayerId: candidate.source_player_id,
			market: candidate.market,
			l10Hits: candidate.l10_hits,
			l10Games: candidate.l10_games,
			l5Hits: candidate.l5_hits,
			l5Games: candidate.l5_games,
			evidenceTier: candidate.evidence_tier,
			momentum: candidate.momentum,
			opponentPercentile: candidate.opponent_percentile,
		})),
	};
}

/** First freeze for a day wins: an existing day is left untouched (`created: false`). */
export async function insertPregameArchive(db: Db, archive: PregameArchive): Promise<{ created: boolean }> {
	const rows = archiveRows(archive);
	return db.transaction(async (tx) => {
		const inserted = await tx
			.insert(pregameArchive)
			.values(rows.archive)
			.onConflictDoNothing({ target: pregameArchive.slateDay })
			.returning({ slateDay: pregameArchive.slateDay });
		if (!inserted.length) return { created: false };
		if (rows.candidates.length) await tx.insert(pregameCandidates).values(rows.candidates);
		return { created: true };
	});
}

export async function loadPregameArchives(db: Db): Promise<PregameArchive[]> {
	const rows = await db
		.select({ slateDay: pregameArchive.slateDay, payload: pregameArchive.payload })
		.from(pregameArchive)
		.orderBy(asc(pregameArchive.slateDay));
	return rows.map(({ slateDay, payload }) => {
		const archive = validate(PregameArchiveSchema, payload, `stored pregame archive ${slateDay}`);
		if (archive.slate_date_eastern !== slateDay) {
			throw new ValueError(`Stored pregame archive ${slateDay} carries day ${archive.slate_date_eastern}`);
		}
		return archive;
	});
}

// ---------------------------------------------------------------- settlement + backtest

export async function loadVerifiedFinalGameIds(db: Db): Promise<string[]> {
	const rows = await db
		.select({ gameId: verifiedFinalGames.gameId })
		.from(verifiedFinalGames)
		.orderBy(asc(verifiedFinalGames.gameId));
	return rows.map((row) => String(row.gameId));
}

/**
 * Records game ids verified as OFF/FINAL (first verification kept). The
 * pipeline only tracks membership, not which of the two final states it saw.
 * Returns how many ids were new.
 */
export async function saveVerifiedFinalGames(db: Db, ids: Iterable<string>): Promise<number> {
	const unique = [...new Set(Array.from(ids, gameIdNumber))];
	if (!unique.length) return 0;
	const inserted = await db
		.insert(verifiedFinalGames)
		.values(unique.map((gameId) => ({ gameId, state: "OFF/FINAL", verifiedAt: sql`now()` })))
		.onConflictDoNothing({ target: verifiedFinalGames.gameId })
		.returning({ gameId: verifiedFinalGames.gameId });
	return inserted.length;
}

export interface CandidateKey {
	slateDay: string;
	ordinal: number;
	gameId: number;
	team: string;
	sourcePlayerId: string;
	market: string;
}

export interface MatchedSettlement {
	slateDay: string;
	ordinal: number;
	entry: SettledEntry;
}

const candidateKey = (day: string, gameId: number, team: string, sourcePlayerId: string, market: string) =>
	JSON.stringify([day, gameId, team, sourcePlayerId, market]);

/**
 * Pairs settled entries with their frozen candidate ordinal by
 * (slate day, game id, team, source player id, market). Repeated keys pair in
 * ordinal order (results follow archive order); entries without a frozen
 * candidate are returned as unmatched.
 */
export function matchSettlementOrdinals(
	candidates: CandidateKey[],
	results: SettledEntry[],
): { matched: MatchedSettlement[]; unmatched: SettledEntry[] } {
	const queues = new Map<string, number[]>();
	for (const candidate of [...candidates].sort((a, b) => a.ordinal - b.ordinal)) {
		const key = candidateKey(
			candidate.slateDay,
			candidate.gameId,
			candidate.team,
			candidate.sourcePlayerId,
			candidate.market,
		);
		queues.set(key, [...(queues.get(key) ?? []), candidate.ordinal]);
	}
	const matched: MatchedSettlement[] = [];
	const unmatched: SettledEntry[] = [];
	for (const entry of results) {
		const key = candidateKey(
			entry.slate_date_eastern,
			gameIdNumber(entry.game_id),
			entry.team,
			entry.source_player_id,
			entry.market,
		);
		const ordinal = queues.get(key)?.shift();
		if (ordinal === undefined) unmatched.push(entry);
		else matched.push({ slateDay: entry.slate_date_eastern, ordinal, entry });
	}
	return { matched, unmatched };
}

/**
 * Upserts the latest settlement per frozen candidate. A settlement computed
 * through an earlier date never overwrites a later one.
 */
export async function saveSettlements(
	db: Db,
	runId: string | null,
	throughDate: string,
	results: SettledEntry[],
): Promise<{ saved: number; unmatched: SettledEntry[] }> {
	assertIsoDay(throughDate);
	const entries = results.map((entry) => validate(SettledEntrySchema, entry, "settled entry"));
	const days = [...new Set(entries.map((entry) => entry.slate_date_eastern))];
	if (!days.length) return { saved: 0, unmatched: [] };
	const candidates = await db
		.select({
			slateDay: pregameCandidates.slateDay,
			ordinal: pregameCandidates.ordinal,
			gameId: pregameCandidates.gameId,
			team: pregameCandidates.team,
			sourcePlayerId: pregameCandidates.sourcePlayerId,
			market: pregameCandidates.market,
		})
		.from(pregameCandidates)
		.where(inArray(pregameCandidates.slateDay, days));
	const { matched, unmatched } = matchSettlementOrdinals(candidates, entries);
	if (!matched.length) return { saved: 0, unmatched };
	const saved = await db
		.insert(settlements)
		.values(
			matched.map(({ slateDay, ordinal, entry }) => ({
				slateDay,
				ordinal,
				status: entry.status,
				hit: entry.hit,
				actual: entry.actual,
				reason: entry.reason,
				throughDate,
				settledAt: sql`now()`,
				runId,
			})),
		)
		.onConflictDoUpdate({
			target: [settlements.slateDay, settlements.ordinal],
			set: {
				status: sql`excluded.status`,
				hit: sql`excluded.hit`,
				actual: sql`excluded.actual`,
				reason: sql`excluded.reason`,
				throughDate: sql`excluded.through_date`,
				settledAt: sql`excluded.settled_at`,
				runId: sql`excluded.run_id`,
			},
			setWhere: sql`${settlements.throughDate} <= excluded.through_date`,
		})
		.returning({ ordinal: settlements.ordinal });
	return { saved: saved.length, unmatched };
}

export async function saveBacktestReport(db: Db, runId: string | null, report: BacktestReport): Promise<number> {
	const payload = validate(BacktestReportSchema, report, "backtest report");
	const [row] = await db
		.insert(backtestReports)
		.values({ runId, throughDate: payload.through_date, schemaVersion: payload.schema_version, payload })
		.returning({ id: backtestReports.id });
	return row.id;
}

/** Id of a stored report with exactly this content, if any (used to keep imports idempotent). */
export async function findBacktestReport(db: Db, report: BacktestReport): Promise<number | null> {
	const payload = validate(BacktestReportSchema, report, "backtest report");
	const [row] = await db
		.select({ id: backtestReports.id })
		.from(backtestReports)
		.where(
			and(
				eq(backtestReports.throughDate, payload.through_date),
				sql`${backtestReports.payload} = ${JSON.stringify(payload)}::jsonb`,
			),
		)
		.orderBy(asc(backtestReports.id))
		.limit(1);
	return row?.id ?? null;
}

/** Latest stored backtest report (by through date, then insertion). */
export async function getLatestBacktestReport(db: Db): Promise<BacktestReport | null> {
	const [row] = await db
		.select({ payload: backtestReports.payload })
		.from(backtestReports)
		.orderBy(desc(backtestReports.throughDate), desc(backtestReports.id))
		.limit(1);
	return row ? validate(BacktestReportSchema, row.payload, "stored backtest report") : null;
}

// ---------------------------------------------------------------- coaching library

export const COACH_MANDATORY_FIELDS = ["name", "style", "commentary", "implication", "source_title", "url"] as const;

export interface CoachingRow {
	team: string;
	reviewedOn: string;
	name: string;
	style: string;
	commentary: string;
	implication: string;
	sourceTitle: string;
	url: string;
	sourcePublishedOn: string | null;
	record: Record<string, unknown>;
	sourcePolicy: string | null;
}

export interface SkippedCoachingRecord {
	team: string;
	reason: string;
}

const isNonBlank = (value: unknown): value is string => typeof value === "string" && value.trim() !== "";

/**
 * One row per team review. The effective review date is the team's own
 * `reviewed_on` key when present, else the library's (the legacy reader's
 * `record.get("reviewed_on", library.get("reviewed_on"))`). Records missing a
 * mandatory field or a valid review date are skipped and reported.
 */
export function coachingRows(library: CoachingLibrary): { rows: CoachingRow[]; skipped: SkippedCoachingRecord[] } {
	const parsed = validate(CoachingLibrarySchema, library, "coaching library");
	const rows: CoachingRow[] = [];
	const skipped: SkippedCoachingRecord[] = [];
	for (const [team, record] of Object.entries(parsed.teams ?? {})) {
		if (!/^[A-Z]{3}$/.test(team)) {
			skipped.push({ team, reason: "team code is not a 3-letter NHL code" });
			continue;
		}
		const missing = COACH_MANDATORY_FIELDS.filter((field) => !isNonBlank(record[field]));
		if (missing.length) {
			skipped.push({ team, reason: `missing mandatory field(s): ${missing.join(", ")}` });
			continue;
		}
		const reviewed = "reviewed_on" in record ? record.reviewed_on : parsed.reviewed_on;
		try {
			assertIsoDay(reviewed);
		} catch {
			skipped.push({ team, reason: `invalid reviewed_on: ${JSON.stringify(reviewed ?? null)}` });
			continue;
		}
		const published = record.source_published_on;
		rows.push({
			team,
			reviewedOn: reviewed as string,
			name: record.name as string,
			style: record.style as string,
			commentary: record.commentary as string,
			implication: record.implication as string,
			sourceTitle: record.source_title as string,
			url: record.url as string,
			sourcePublishedOn: typeof published === "string" ? published : null,
			record,
			sourcePolicy: parsed.source_policy ?? null,
		});
	}
	return { rows, skipped };
}

/** Upserts one row per (team, effective reviewed_on); returns saved count and skipped records. */
export async function upsertCoachingLibrary(
	db: Db,
	library: CoachingLibrary,
): Promise<{ saved: number; skipped: SkippedCoachingRecord[] }> {
	const { rows, skipped } = coachingRows(library);
	if (!rows.length) return { saved: 0, skipped };
	await db
		.insert(coachingReviews)
		.values(rows)
		.onConflictDoUpdate({
			target: [coachingReviews.team, coachingReviews.reviewedOn],
			set: {
				name: sql`excluded.name`,
				style: sql`excluded.style`,
				commentary: sql`excluded.commentary`,
				implication: sql`excluded.implication`,
				sourceTitle: sql`excluded.source_title`,
				url: sql`excluded.url`,
				sourcePublishedOn: sql`excluded.source_published_on`,
				record: sql`excluded.record`,
				sourcePolicy: sql`excluded.source_policy`,
				importedAt: sql`now()`,
			},
		});
	return { saved: rows.length, skipped };
}
