/**
 * Immutable pregame shortlist archives and conservative retrospective result
 * audit (port of src/backtest.py). Archives store ONLY information visible at
 * collection time; settlement requires a finalized NHL game and an exact source
 * player ID, date, team and opponent match. Hit rates are never forecasts.
 */
import { canonical } from "./collect.ts";
import { ValueError } from "./errors.ts";
import { pyStr } from "./names.ts";
import { pyFromIsoformat } from "./official-slate.ts";
import { pyRound } from "./py.ts";
import {
	type Aggregate,
	BACKTEST_SCHEMA,
	type BacktestReport,
	isUpcomingState,
	MATCHUPS_SCHEMA,
	PREGAME_SCHEMA,
	type PregameArchive,
	type PregameCandidate,
	type SettledEntry,
} from "./schemas/derived.ts";
import type { CsvRow } from "./schemas/sources.ts";
import { assertIsoDay } from "./time.ts";

export const OUTCOME_FIELDS: Readonly<Record<string, readonly [string | null, number]>> = {
	sog2: ["Shots", 2],
	blocks2: ["Blocked Shots", 2],
	points1: [null, 1],
	assists1: ["Assists", 1],
};
export const ARCHIVE_VERSION = PREGAME_SCHEMA;

type Json = Record<string, unknown>;

/** The feed fields freeze reads (a full MatchupFeed satisfies it). */
export interface FreezeFeed {
	schema_version?: unknown;
	slate_date_eastern: string;
	generated_at_utc: string;
	data_snapshot_as_of: string;
	slate_shortlist_method?: string;
	slate_shortlist?: readonly Json[] | null;
	games?: readonly Json[];
}

/**
 * First pregame observation for an Eastern date wins, regardless of later
 * rebuilds. `existingForDay` is the stored archive for that day, if any; the
 * returned archive is new only when `created` is true.
 */
export function freeze(
	feed: FreezeFeed,
	existingForDay: PregameArchive | Json | null,
): { archive: PregameArchive | null; created: boolean } {
	if (feed.schema_version !== MATCHUPS_SCHEMA) throw new ValueError("Unknown matchup feed version");
	const entries = feed.slate_shortlist || [];
	if (!entries.length) return { archive: null, created: false };
	const day = assertIsoDay(feed.slate_date_eastern);
	const generated = pyFromIsoformat(feed.generated_at_utc.replace("Z", "+00:00"));
	if (!generated.aware) throw new ValueError("Generated timestamp must be timezone aware");
	const games = new Map<string, Json>();
	for (const g of feed.games ?? []) games.set((g.game as Json).id as string, g);
	const frozen: PregameCandidate[] = [];
	for (const item of entries) {
		const game = games.get(item.game_id as string);
		const info = game?.game as Json | undefined;
		if (!game || !info || game.data_status !== "ready" || !isUpcomingState(info.game_state)) continue;
		const start = pyFromIsoformat((info.start_utc as string).replace("Z", "+00:00"));
		if (!start.aware || generated.ms >= start.ms) continue;
		frozen.push({
			game_id: item.game_id as string,
			start_utc: info.start_utc as string,
			away: item.away as string,
			home: item.home as string,
			team: item.team as string,
			player: item.player as string,
			source_player_id: item.source_player_id ? pyStr(item.source_player_id) : "",
			market: item.market as string,
			l10_hits: item.l10_hits as number,
			l10_games: item.l10_games as number,
			l5_hits: (item.l5_hits ?? null) as number | null,
			l5_games: (item.l5_games ?? null) as number | null,
			evidence_tier: (item.evidence_tier ?? null) as string | null,
			momentum: (item.momentum ?? null) as string | null,
			opponent_percentile: (item.opponent_percentile ?? null) as number | null,
		});
	}
	if (!frozen.length) return { archive: null, created: false };
	// Existing archives are immutable. Never revise recorded candidates in place.
	if (existingForDay) {
		if (existingForDay.schema_version !== ARCHIVE_VERSION) {
			throw new ValueError(`Unexpected existing archive schema: pregame_archive/${day}.json`);
		}
		return { archive: existingForDay as PregameArchive, created: false };
	}
	return {
		archive: {
			schema_version: ARCHIVE_VERSION,
			slate_date_eastern: day,
			captured_at_utc: feed.generated_at_utc,
			data_snapshot_as_of: feed.data_snapshot_as_of,
			method: Object.hasOwn(feed, "slate_shortlist_method") ? (feed.slate_shortlist_method as string) : "",
			rules: "First saved pregame snapshot only. Do not retroactively backfill past days.",
			candidates: frozen,
		},
		created: true,
	};
}

/** Skater rows keyed by (source ID, date, team, opponent). */
export type SkaterIndex = Map<string, CsvRow[]>;

const indexKey = (id: string, day: string, team: string, opp: string) => JSON.stringify([id, day, team, opp]);

/** Use the source's stable ID only; ambiguous duplicate appearances stay visible as multiple rows. */
export function skaterIndex(rows: readonly CsvRow[], season: string): SkaterIndex {
	const indexed: SkaterIndex = new Map();
	for (const row of rows) {
		if (row.Season !== season) continue;
		const day = Object.hasOwn(row, "Date") ? row.Date : "";
		if (!day) continue;
		const key = indexKey(
			Object.hasOwn(row, "ID") ? pyStr(row.ID) : "",
			day,
			canonical(row.Team ?? ""),
			canonical(row.Opp ?? ""),
		);
		const bucket = indexed.get(key);
		if (bucket) bucket.push(row);
		else indexed.set(key, [row]);
	}
	return indexed;
}

/** Python `int(text)` for a CSV cell, with Python's KeyError/TypeError/ValueError messages. */
function csvInt(row: CsvRow, field: string): number {
	if (!Object.hasOwn(row, field)) throw new ValueError(`'${field}'`);
	const value = row[field];
	if (value === undefined || value === null) {
		throw new ValueError("int() argument must be a string, a bytes-like object or a real number, not 'NoneType'");
	}
	const text = value.trim();
	if (!/^[+-]?\d+(_\d+)*$/.test(text)) throw new ValueError(`invalid literal for int() with base 10: '${value}'`);
	return Number(text.replaceAll("_", ""));
}

/** Conservatively settle: missing skater rows are NEVER interpreted as misses. */
export function resolveCandidate(
	candidate: PregameCandidate,
	day: string,
	rows: SkaterIndex,
	finalGames: ReadonlySet<string>,
	today: string,
): SettledEntry {
	const result: SettledEntry = {
		...candidate,
		slate_date_eastern: day,
		status: "pending",
		hit: null,
		actual: null,
		reason: null,
	};
	if (day >= today) {
		result.reason = "Slate date is not in the past";
		return result;
	}
	if (!finalGames.has(candidate.game_id)) {
		result.reason = "Final NHL game verification unavailable";
		return result;
	}
	const team = candidate.team;
	const opp = team === candidate.away ? candidate.home : candidate.away;
	const found = rows.get(indexKey(pyStr(candidate.source_player_id), day, canonical(team), canonical(opp))) ?? [];
	if (found.length !== 1) {
		result.status = "unverified";
		result.reason = "No unique matching player game in the published source (DNP, lag or ambiguity)";
		return result;
	}
	const row = found[0];
	let actual: number;
	let threshold: number;
	try {
		if (!Object.hasOwn(OUTCOME_FIELDS, candidate.market)) throw new ValueError("Unknown player market");
		const [field, need] = OUTCOME_FIELDS[candidate.market];
		threshold = need;
		actual = field === null ? csvInt(row, "Goals") + csvInt(row, "Assists") : csvInt(row, field);
		if (actual < 0) throw new ValueError("Negative game stat");
	} catch (error) {
		result.status = "unverified";
		result.reason = `Invalid game-stat source: ${(error instanceof Error ? error.message : String(error)).slice(0, 90)}`;
		return result;
	}
	result.status = actual >= threshold ? "hit" : "miss";
	result.hit = actual >= threshold;
	result.actual = actual;
	result.reason = "Final NHL game verified; one player appearance matched by source ID/date/teams";
	return result;
}

function aggregate(items: readonly SettledEntry[]): Aggregate {
	const hits = items.filter((x) => x.status === "hit").length;
	const misses = items.filter((x) => x.status === "miss").length;
	const resolved = hits + misses;
	return {
		screened: items.length,
		resolved,
		hits,
		misses,
		unverified: items.filter((x) => x.status === "unverified").length,
		pending: items.filter((x) => x.status === "pending").length,
		observed_hit_rate: resolved ? pyRound(hits / resolved, 3) : null,
	};
}

/** Settle every archived candidate; `report.entries` keeps the last 150, `results` all of them. */
export function backtestReport(
	archives: readonly (PregameArchive | Json)[],
	rows: readonly CsvRow[],
	finalGames: ReadonlySet<string>,
	today: string,
): { report: BacktestReport; results: SettledEntry[] } {
	// Source seasons differ by league year; derive the exact season from the
	// published player-game records instead of guessing from dates.
	const seasons = new Set<string>();
	for (const row of rows) if (row.Season) seasons.add(row.Season);
	let indexed: SkaterIndex;
	if (seasons.size === 1) {
		indexed = skaterIndex(rows, [...seasons][0]);
	} else {
		indexed = new Map();
		for (const season of seasons) {
			for (const [key, value] of skaterIndex(rows, season)) indexed.set(key, [...(indexed.get(key) ?? []), ...value]);
		}
	}
	const results: SettledEntry[] = [];
	const ordered = [...archives].sort((a, b) =>
		(a.slate_date_eastern as string) < (b.slate_date_eastern as string)
			? -1
			: (a.slate_date_eastern as string) > (b.slate_date_eastern as string)
				? 1
				: 0,
	);
	for (const archive of ordered) {
		if (archive.schema_version !== ARCHIVE_VERSION) throw new ValueError("Invalid frozen slate archive version");
		const day = archive.slate_date_eastern as string;
		for (const candidate of archive.candidates as PregameCandidate[]) {
			results.push(resolveCandidate(candidate, day, indexed, finalGames, today));
		}
	}
	const tiers = [...new Set(results.map((x) => x.evidence_tier).filter((tier): tier is string => !!tier))].sort();
	const report: BacktestReport = {
		schema_version: BACKTEST_SCHEMA,
		through_date: today,
		evaluation:
			"Prospective frozen pregame shortlist only. Observed hit frequency, not model accuracy, implied probability, or profitability.",
		archive_days: archives.length,
		summary: aggregate(results),
		by_market: Object.fromEntries(
			Object.keys(OUTCOME_FIELDS).map((market) => [market, aggregate(results.filter((x) => x.market === market))]),
		),
		by_evidence_tier: Object.fromEntries(
			tiers.map((tier) => [tier, aggregate(results.filter((x) => x.evidence_tier === tier))]),
		),
		entries: results.slice(-150),
	};
	return { report, results };
}
