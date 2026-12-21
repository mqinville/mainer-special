/**
 * Client-safe display vocabulary for research documents. Labels, help text
 * and caveats are carried over verbatim from the legacy renderers
 * (src/render_matchups.py, src/render_dashboard.py).
 */
import type { EvidenceTier, InterestLevel, Market, MomentumLevel, TeamWindow } from "@mainer/core/schemas/derived";

export const MARKET_LABELS: Record<Market, string> = {
	sog2: "2+ shots",
	blocks2: "2+ blocks",
	points1: "1+ point",
	assists1: "1+ assist",
};

export function marketLabel(market: string): string {
	return MARKET_LABELS[market as Market] ?? market;
}

export const MARKET_FILTERS = ["all", "sog2", "blocks2", "points1", "assists1"] as const;
export type MarketFilter = (typeof MARKET_FILTERS)[number];

/** Player-intelligence market tabs. */
export const PLAYER_MARKET_TABS: ReadonlyArray<readonly [MarketFilter, string]> = [
	["all", "Top across all"],
	["sog2", "2+ shots"],
	["blocks2", "2+ blocks"],
	["points1", "1+ point"],
	["assists1", "1+ assist"],
];

/** Shortlist event tabs. */
export const SHORTLIST_MARKET_TABS: ReadonlyArray<readonly [MarketFilter, string]> = [
	["all", "All"],
	["sog2", "Shots"],
	["blocks2", "Blocks"],
	["points1", "Points"],
	["assists1", "Assists"],
];

export const CROSSMARKET_LABELS: Record<Market, string> = {
	sog2: "Shots",
	blocks2: "Blocks",
	points1: "Points",
	assists1: "Assists",
};

export const L10_MINIMUMS = [6, 7, 8, 9, 10] as const;

export const TIER_LABELS: Record<EvidenceTier, string> = {
	aligned: "History + matchup aligned",
	history: "History-led",
	context: "Matchup-supported",
	mixed: "Mixed / monitor",
};

export const TIER_HELP: Record<EvidenceTier, string> = {
	aligned:
		"The player recorded at least 8 hits in L10 and 4 in L5. Their team has supportive 5v5 production and the opponent's recent defensive event rate ranks in at least the league's 60th percentile. This is historical screening, not a hit probability.",
	history:
		"The player recorded at least 8 hits in L10 and 4 in L5, but the opponent or team 5v5 context does not fully agree. Strong recent history alone is not proof of a favorable matchup.",
	context:
		"The player recorded at least 7 hits in L10 and 3 in L5, with an opponent 5v5 defensive rate in at least the 60th percentile. Team-level weaknesses are not player-specific forecasts.",
	mixed:
		"The player passed the minimum 6/10 historical threshold, but recent results or team context are weaker or incomplete. Open Why this candidate? for details.",
};

export const EVIDENCE_TIERS: readonly EvidenceTier[] = ["aligned", "history", "context", "mixed"];

export function safeTier(tier: unknown): EvidenceTier {
	return typeof tier === "string" && tier in TIER_LABELS ? (tier as EvidenceTier) : "mixed";
}

export const MOMENTUM_NAMES: Record<MomentumLevel, string> = {
	rising: "Rising",
	declining: "Declining",
	stable: "Stable",
	mixed: "Mixed",
	unavailable: "Unavailable",
};

export function safeMomentum(level: unknown): MomentumLevel {
	return typeof level === "string" && level in MOMENTUM_NAMES ? (level as MomentumLevel) : "unavailable";
}

export function safeInterest(level: unknown): InterestLevel {
	const allowed: readonly InterestLevel[] = ["strong", "mixed", "watch", "neutral", "unavailable"];
	return allowed.includes(level as InterestLevel) ? (level as InterestLevel) : "unavailable";
}

/** A finite number, or null: missing values are never coerced to zero. */
export function verifiedRate(data: object | null | undefined, key: string): number | null {
	if (!data) return null;
	const value = (data as Record<string, unknown>)[key];
	return typeof value === "number" && Number.isFinite(value) ? value : null;
}

export function isNum(value: unknown): value is number {
	return typeof value === "number" && Number.isFinite(value);
}

/** Fixed-point text, or an em dash for a missing value. */
export function fixed(value: unknown, digits: number, missing = "—"): string {
	return isNum(value) ? value.toFixed(digits) : missing;
}

export function signed(value: number, digits: number): string {
	return (value >= 0 ? "+" : "") + value.toFixed(digits);
}

export function percent(rate: unknown, digits: number): string {
	return isNum(rate) ? `${(rate * 100).toFixed(digits)}%` : "—";
}

/** America/Toronto start time, matching the legacy en-CA formatter. */
export function easternTime(iso: string): string {
	const instant = new Date(iso);
	if (Number.isNaN(instant.getTime())) return "Start time unavailable";
	return instant.toLocaleString("en-CA", {
		timeZone: "America/Toronto",
		hour: "numeric",
		minute: "2-digit",
		month: "short",
		day: "numeric",
	});
}

/** 5v5 team metrics shown on the lens and profile tables: [key, label, fixed scale max]. */
export const PROTECTED_METRICS: ReadonlyArray<readonly [keyof TeamWindow, string, number]> = [
	["xgf60", "Expected goals for / 60", 5],
	["xga60", "Expected goals conceded / 60", 5],
	["cf60", "Corsi attempts for / 60", 100],
	["ca60", "Corsi attempts conceded / 60", 100],
	["ff60", "Fenwick unblocked for / 60", 85],
	["fa60", "Fenwick unblocked conceded / 60", 85],
	["hdf60", "High-danger chances for / 60", 25],
	["hda60", "High-danger chances conceded / 60", 25],
];

export const PROFILE_ROWS: ReadonlyArray<readonly [string, keyof TeamWindow]> = [
	["xGF/60", "xgf60"],
	["xGA/60", "xga60"],
	["Corsi for/60", "cf60"],
	["Corsi against/60", "ca60"],
	["Fenwick for/60", "ff60"],
	["Fenwick against/60", "fa60"],
	["High-danger for/60", "hdf60"],
	["High-danger against/60", "hda60"],
];

/** Official all-situations pressure: [key, label, fixed scale max, conceded]. */
export const ALL_PRESSURE_METRICS = [
	["shots_for", "Shots on goal / game", 42, false],
	["shots_against", "Shots allowed / game", 42, true],
	["blocks_for", "Blocks / game", 28, false],
	["blocks_against", "Opponent blocks / game", 28, true],
	["goals_for", "Goals / game", 7, false],
	["goals_against", "Goals conceded / game", 7, true],
] as const;

/** Observatory metrics: [key, label, fixed scale max, against]. */
export const OBSERVATORY_METRICS: ReadonlyArray<readonly [keyof TeamWindow, string, number, boolean]> = [
	["xgf60", "xG for / 60", 5, false],
	["xga60", "xG against / 60", 5, true],
	["cf60", "Corsi attempts for / 60", 100, false],
	["ca60", "Corsi attempts against / 60", 100, true],
	["ff60", "Fenwick attempts for / 60", 85, false],
	["fa60", "Fenwick attempts against / 60", 85, true],
	["hdf60", "High-danger shots for / 60", 25, false],
	["hda60", "High-danger shots against / 60", 25, true],
];

/** Width (0..100) of a fixed-scale meter; a missing value draws an empty meter. */
export function meterWidth(value: number | null, max: number): number {
	return value === null ? 0 : Math.max(0, Math.min(100, (value / max) * 100));
}

export const MONEYPUCK_DATA_URL = "https://moneypuck.com/data.htm";
export const PLAYER_LOGS_URL = "https://github.com/xtheredshirtx/fanduel-player-data/tree/main/NHL";

/** America/Toronto clock time only, e.g. "7:00 PM". */
export function easternClock(iso: string): string {
	const instant = new Date(iso);
	if (Number.isNaN(instant.getTime())) return "Time unavailable";
	return instant.toLocaleTimeString("en-US", { timeZone: "America/Toronto", hour: "numeric", minute: "2-digit" });
}

/** A calendar label for an Eastern slate day (`YYYY-MM-DD`), independent of the viewer's time zone. */
export function dayLabel(day: string, options: Intl.DateTimeFormatOptions): string {
	const [year, month, date] = day.split("-").map(Number);
	return new Date(Date.UTC(year, month - 1, date, 12)).toLocaleDateString("en-US", { ...options, timeZone: "UTC" });
}

/** W-L-OTL over the given form games, oldest to newest. */
export function formRecord(items: ReadonlyArray<{ result: "W" | "L" | "OTL" }>): string {
	const record = { W: 0, L: 0, OTL: 0 };
	for (const item of items) record[item.result] += 1;
	return `${record.W}-${record.L}-${record.OTL}`;
}
