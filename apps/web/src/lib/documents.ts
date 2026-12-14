import type {
	AuditReport,
	BacktestReport,
	CollectorSnapshot,
	HobbyQuality,
	MatchupFeed,
	PlayerWindows,
} from "@mainer/core/schemas/derived";

export type ResearchKind = "hobby" | "pregame";

/** The research document served for a slate day (`research_current`). */
export interface SlateDocument {
	kind: ResearchKind;
	documentId: number;
	updatedAt: string;
	feed: MatchupFeed;
	/** Hobby envelope metadata; null for a pregame matchup feed. */
	hobby: { slate_date_eastern: string; generated_at_utc: string; quality: HobbyQuality } | null;
}

export interface SlatePageData {
	/** Requested Eastern slate date. */
	day: string;
	/** Today's America/Toronto slate date, computed on the server at request time. */
	today: string;
	/** Days with stored research, newest first. */
	availableDays: string[];
	document: SlateDocument | null;
	/** Validation failure of the stored research document, if any. */
	documentError: string | null;
	backtest: BacktestReport | null;
	backtestError: string | null;
	/** Server runtime that produced the response, e.g. "Bun 1.3.4". */
	runtime: string;
}

/** Collector player without per-game rows (stripped server-side). */
export type ObservatoryPlayer = Omit<PlayerWindows, "recent_games">;
export type ObservatorySnapshot = Omit<CollectorSnapshot, "players" | "goalie_rows"> & {
	players: ObservatoryPlayer[];
};

export interface ObservatoryAudit {
	passed: boolean;
	failure: string | null;
	report: AuditReport | null;
	reportError: string | null;
}

export interface ObservatoryData {
	snapshot: ObservatorySnapshot | null;
	snapshotError: string | null;
	audit: ObservatoryAudit | null;
	runtime: string;
}
