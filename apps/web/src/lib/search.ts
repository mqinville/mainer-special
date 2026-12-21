import { z } from "zod";
import { MARKET_FILTERS } from "./research";

/** Invalid or missing values fall back to defaults instead of failing the route. */
const marketFilter = z.enum(MARKET_FILTERS).catch("all");
const minimum = z.coerce.number().int().min(6).max(10).catch(6);
const window = z.enum(["l5", "l10"]);

/** Sections of the matchup view (shown when `game` is set). */
export const MATCHUP_TABS = ["overview", "players", "lineups", "stats", "sources"] as const;
export type MatchupTab = (typeof MATCHUP_TABS)[number];

/**
 * NHL game ids are digits. Kept numeric so the router writes `game=2026020528`
 * (it JSON-quotes digit-only strings); compare with `String(game)`.
 */
const optionalGameId = z.coerce.number().int().positive().optional().catch(undefined);

const text = z
	.union([z.string(), z.number()])
	.transform((value) => String(value).slice(0, 80))
	.catch("");

export const slateSearchSchema = z.object({
	game: optionalGameId,
	market: marketFilter.default("all"),
	team: z
		.string()
		.regex(/^(both|[A-Z]{2,4})$/)
		.catch("both")
		.default("both"),
	playerMin: minimum.default(6),
	sort: z.enum(["l10", "l5", "name"]).catch("l10").default("l10"),
	q: text.default(""),
	all: z.boolean().catch(false).default(false),
	tab: z.enum(MATCHUP_TABS).catch("overview").default("overview"),
	/** Window of the 5v5 comparison bars on the matchup overview. */
	lens: window.catch("l10").default("l10"),
});
export type SlateSearch = z.infer<typeof slateSearchSchema>;

/** Default values, stripped from URLs so a bare `/slate/<day>` stays bare. */
export const SLATE_SEARCH_DEFAULTS = {
	market: "all",
	team: "both",
	playerMin: 6,
	sort: "l10",
	q: "",
	all: false,
	tab: "overview",
	lens: "l10",
} as const satisfies Omit<SlateSearch, "game">;

/** Player-leads page filters: research event and historical L10 minimum. */
export const leadsSearchSchema = z.object({
	market: marketFilter.default("all"),
	min: minimum.default(6),
});
export type LeadsSearch = z.infer<typeof leadsSearchSchema>;

export const LEADS_SEARCH_DEFAULTS = { market: "all", min: 6 } as const satisfies LeadsSearch;

export const observatorySearchSchema = z.object({
	a: z
		.string()
		.regex(/^[A-Z]{2,4}$/)
		.optional()
		.catch(undefined),
	b: z
		.string()
		.regex(/^[A-Z]{2,4}$/)
		.optional()
		.catch(undefined),
	window: window.catch("l10").default("l10"),
	market: z.enum(["sog2", "blocks2", "points1", "assists1"]).catch("sog2").default("sog2"),
	playerWindow: window.catch("l10").default("l10"),
	q: text.default(""),
});
export type ObservatorySearch = z.infer<typeof observatorySearchSchema>;

export const OBSERVATORY_SEARCH_DEFAULTS = {
	window: "l10",
	market: "sog2",
	playerWindow: "l10",
	q: "",
} as const satisfies Omit<ObservatorySearch, "a" | "b">;
