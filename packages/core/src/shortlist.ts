/**
 * Port of src/shortlist.py. Auditable, diversified research shortlist; never
 * betting recommendations.
 *
 * Selection order is lexicographic (not a calibrated score):
 * 1. evidence alignment tier, 2. rising/mixed/stable/declining usage,
 * 3. observed L10 hits, 4. L5 hits.
 * Use no more than two player-markets per matchup, three per market, or one
 * per player. Seed one entry per eligible matchup before filling remaining slots.
 */
import { sortBy } from "./py.ts";
import type { Market, ShortlistEntry } from "./schemas/derived.ts";

export const TIER_PRIORITY: Record<string, number> = { aligned: 0, history: 1, context: 2, mixed: 3 };
const MOMENTUM_PRIORITY: Record<string, number> = { rising: 0, stable: 1, mixed: 2, declining: 3, unavailable: 4 };
export const MAX_SHORTLIST = 8;
export const MAX_PER_GAME = 2;
export const MAX_PER_MARKET = 3;

/** The parts of a player opportunity the shortlist reads. */
export interface ShortlistPlayer {
	player: string;
	source_player_id?: string | null;
	market: Market | string;
	l10_hits?: number;
	l10_games?: number;
	l5_hits?: number | null;
	l5_games?: number | null;
	screening?: { tier?: string };
	opportunity_momentum?: { level?: string };
	opponent_league_percentile?: number | null;
	opponent_5v5_column?: string | null;
}

/** The parts of a matchup row the shortlist reads. */
export interface ShortlistGame {
	game: { id: string; away: string; home: string };
	data_status?: string;
	player_opportunities?: Record<string, readonly ShortlistPlayer[]>;
}

interface Candidate {
	game_index: number;
	game_id: string;
	away: string;
	home: string;
	team: string;
	player: ShortlistPlayer;
}

const lookup = (table: Record<string, number>, key: unknown, fallback: number) =>
	typeof key === "string" && Object.hasOwn(table, key) ? table[key] : fallback;

function candidateOrder(row: Candidate): (string | number)[] {
	const p = row.player;
	return [
		lookup(TIER_PRIORITY, p.screening?.tier, 4),
		lookup(MOMENTUM_PRIORITY, p.opportunity_momentum?.level, 5),
		-(p.l10_hits ?? 0),
		-(Number.isInteger(p.l5_hits) ? (p.l5_hits as number) : -1),
		p.player ?? "",
		p.market ?? "",
		row.game_index,
	];
}

const playerKey = (item: Candidate) => JSON.stringify([item.team, item.player.source_player_id || item.player.player]);

export function shortlist(games: readonly ShortlistGame[], limit: number = MAX_SHORTLIST): ShortlistEntry[] {
	if (limit <= 0) return [];
	const unsorted: Candidate[] = [];
	games.forEach((game, index) => {
		if (game.data_status !== "ready") return;
		const info = game.game;
		for (const team of [info.away, info.home]) {
			for (const player of game.player_opportunities?.[team] ?? []) {
				if (player.l10_games !== 10 || (player.l10_hits ?? 0) < 6) continue;
				unsorted.push({ game_index: index, game_id: info.id, away: info.away, home: info.home, team, player });
			}
		}
	});
	const candidates = sortBy(unsorted, candidateOrder);
	const result: ShortlistEntry[] = [];
	const gameCounts = new Map<number, number>();
	const marketCounts = new Map<string, number>();
	const playerKeys = new Set<string>();
	const selected = new Set<string>();
	const tryAdd = (item: Candidate): boolean => {
		const p = item.player;
		const key = playerKey(item);
		if (
			(gameCounts.get(item.game_index) ?? 0) >= MAX_PER_GAME ||
			(marketCounts.get(p.market) ?? 0) >= MAX_PER_MARKET ||
			playerKeys.has(key)
		) {
			return false;
		}
		result.push({
			game_index: item.game_index,
			game_id: item.game_id,
			away: item.away,
			home: item.home,
			team: item.team,
			player: p.player,
			source_player_id: p.source_player_id ?? null,
			market: p.market as Market,
			l10_hits: p.l10_hits as number,
			l10_games: p.l10_games as number,
			l5_hits: p.l5_hits ?? null,
			l5_games: p.l5_games ?? null,
			evidence_tier: p.screening?.tier ?? "mixed",
			momentum: p.opportunity_momentum?.level ?? "unavailable",
			opponent_percentile: p.opponent_league_percentile ?? null,
			opponent_metric: p.opponent_5v5_column ?? null,
		});
		gameCounts.set(item.game_index, (gameCounts.get(item.game_index) ?? 0) + 1);
		marketCounts.set(p.market, (marketCounts.get(p.market) ?? 0) + 1);
		playerKeys.add(key);
		selected.add(JSON.stringify([item.game_index, p.market, key]));
		return true;
	};
	// One representative per game, when possible; never fabricate a candidate.
	for (let gameIdx = 0; gameIdx < games.length; gameIdx++) {
		if (result.length >= limit) break;
		for (const item of candidates) {
			if (item.game_index === gameIdx && tryAdd(item)) break;
		}
	}
	// Fill remaining slots by deterministic evidence order with diversity gates.
	for (const item of candidates) {
		if (result.length >= limit) break;
		if (selected.has(JSON.stringify([item.game_index, item.player.market, playerKey(item)]))) continue;
		tryAdd(item);
	}
	return result;
}
