import {
	type AuditReport,
	AuditReportSchema,
	BacktestReportSchema,
	CollectorSnapshotSchema,
	HobbyBriefingSchema,
	MatchupFeedSchema,
} from "@mainer/core/schemas/derived";
import { slateDay } from "@mainer/core/time";
import {
	auditReports,
	backtestReports,
	collectorSnapshots,
	hobbyBriefings,
	matchupResearch,
	researchCurrent,
} from "@mainer/db/schema";
import { desc, eq, lte } from "drizzle-orm";
import { z } from "zod";
import type { ObservatoryData, ObservatorySnapshot, SlateDocument, SlatePageData } from "#/lib/documents";
import { getDb } from "./db.server";

const AVAILABLE_DAY_LIMIT = 60;

export function serverRuntime(): string {
	return process.versions.bun ? `Bun ${process.versions.bun}` : `Node ${process.versions.node}`;
}

function validationMessage(error: z.ZodError): string {
	return z.prettifyError(error).slice(0, 800);
}

async function currentDocument(day: string): Promise<{ document: SlateDocument | null; error: string | null }> {
	const db = getDb();
	const pointers = await db.select().from(researchCurrent).where(eq(researchCurrent.slateDay, day));
	const hobby = pointers.find((row) => row.kind === "hobby");
	if (hobby) {
		const [row] = await db.select().from(hobbyBriefings).where(eq(hobbyBriefings.id, hobby.documentId));
		if (!row) return { document: null, error: `Hobby briefing ${hobby.documentId} referenced for ${day} is missing.` };
		const parsed = HobbyBriefingSchema.safeParse(row.payload);
		if (!parsed.success) {
			return { document: null, error: `Stored hobby briefing failed validation: ${validationMessage(parsed.error)}` };
		}
		const { briefing, ...envelope } = parsed.data;
		return {
			document: {
				kind: "hobby",
				documentId: row.id,
				updatedAt: hobby.updatedAt,
				feed: briefing,
				hobby: {
					slate_date_eastern: envelope.slate_date_eastern,
					generated_at_utc: envelope.generated_at_utc,
					quality: envelope.quality,
				},
			},
			error: null,
		};
	}
	const pregame = pointers.find((row) => row.kind === "pregame");
	if (!pregame) return { document: null, error: null };
	const [row] = await db.select().from(matchupResearch).where(eq(matchupResearch.id, pregame.documentId));
	if (!row)
		return { document: null, error: `Matchup research ${pregame.documentId} referenced for ${day} is missing.` };
	const parsed = MatchupFeedSchema.safeParse(row.payload);
	if (!parsed.success) {
		return { document: null, error: `Stored matchup research failed validation: ${validationMessage(parsed.error)}` };
	}
	return {
		document: { kind: "pregame", documentId: row.id, updatedAt: pregame.updatedAt, feed: parsed.data, hobby: null },
		error: null,
	};
}

/** Slate page: current research for the day, latest audit report through the day, and stored days. */
export async function loadSlatePage(day: string): Promise<SlatePageData> {
	const db = getDb();
	const [current, backtestRows, dayRows] = await Promise.all([
		currentDocument(day),
		db
			.select()
			.from(backtestReports)
			.where(lte(backtestReports.throughDate, day))
			.orderBy(desc(backtestReports.throughDate), desc(backtestReports.generatedAt), desc(backtestReports.id))
			.limit(1),
		db
			.selectDistinct({ day: researchCurrent.slateDay })
			.from(researchCurrent)
			.orderBy(desc(researchCurrent.slateDay))
			.limit(AVAILABLE_DAY_LIMIT),
	]);
	let backtest: SlatePageData["backtest"] = null;
	let backtestError: string | null = null;
	if (backtestRows[0]) {
		const parsed = BacktestReportSchema.safeParse(backtestRows[0].payload);
		if (parsed.success) backtest = parsed.data;
		else backtestError = `Stored screening audit failed validation: ${validationMessage(parsed.error)}`;
	}
	return {
		day,
		today: slateDay(new Date()),
		availableDays: dayRows.map((row) => row.day),
		document: current.document,
		documentError: current.error,
		backtest,
		backtestError,
		runtime: serverRuntime(),
	};
}

let snapshotCache: { id: number; snapshot: ObservatorySnapshot } | undefined;

/** Observatory: latest publishable collector snapshot (per-game rows stripped) plus its audit. */
export async function loadObservatory(): Promise<ObservatoryData> {
	const db = getDb();
	const [head] = await db
		.select({ id: collectorSnapshots.id })
		.from(collectorSnapshots)
		.where(eq(collectorSnapshots.publishable, true))
		.orderBy(desc(collectorSnapshots.asOf), desc(collectorSnapshots.generatedAt), desc(collectorSnapshots.id))
		.limit(1);
	if (!head) return { snapshot: null, snapshotError: null, audit: null, runtime: serverRuntime() };

	let snapshot = snapshotCache?.id === head.id ? snapshotCache.snapshot : null;
	if (!snapshot) {
		const [row] = await db
			.select({ payload: collectorSnapshots.payload })
			.from(collectorSnapshots)
			.where(eq(collectorSnapshots.id, head.id));
		const parsed = CollectorSnapshotSchema.safeParse(row?.payload);
		if (!parsed.success) {
			return {
				snapshot: null,
				snapshotError: `Stored collector snapshot failed validation: ${validationMessage(parsed.error)}`,
				audit: null,
				runtime: serverRuntime(),
			};
		}
		const { goalie_rows: _goalieRows, players, ...rest } = parsed.data;
		snapshot = { ...rest, players: players.map(({ recent_games: _recentGames, ...player }) => player) };
		snapshotCache = { id: head.id, snapshot };
	}

	const [auditRow] = await db.select().from(auditReports).where(eq(auditReports.snapshotId, head.id)).limit(1);
	let report: AuditReport | null = null;
	let reportError: string | null = null;
	if (auditRow?.payload != null) {
		const parsed = AuditReportSchema.safeParse(auditRow.payload);
		if (parsed.success) report = parsed.data;
		else reportError = `Stored audit report failed validation: ${validationMessage(parsed.error)}`;
	}
	return {
		snapshot,
		snapshotError: null,
		audit: auditRow ? { passed: auditRow.passed, failure: auditRow.failure, report, reportError } : null,
		runtime: serverRuntime(),
	};
}
