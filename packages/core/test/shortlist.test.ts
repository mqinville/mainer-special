import { describe, expect, test } from "bun:test";
import { MAX_PER_GAME, MAX_PER_MARKET, type ShortlistGame, type ShortlistPlayer, shortlist } from "../src/shortlist.ts";

const player = (name: string, market: string, tier = "aligned", momentum = "rising", hits = 9): ShortlistPlayer => ({
	player: name,
	source_player_id: name,
	market,
	l10_hits: hits,
	l10_games: 10,
	l5_hits: 4,
	l5_games: 5,
	screening: { tier },
	opportunity_momentum: { level: momentum },
	opponent_5v5_column: "ca60",
	opponent_league_percentile: 71.9,
});

const game = (i: number, people: ShortlistPlayer[], status = "ready"): ShortlistGame => ({
	game: { id: `${i}`, away: "EDM", home: "PHI" },
	data_status: status,
	player_opportunities: { EDM: people, PHI: [] },
});

describe("Shortlist", () => {
	test("balanced across games and markets", () => {
		const markets = ["sog2", "blocks2", "points1", "assists1"];
		const games = Array.from({ length: 5 }, (_, i) =>
			game(
				i,
				Array.from({ length: 5 }, (_, n) => player(`P${i}_${n}`, markets[n % 4])),
			),
		);
		const result = shortlist(games);
		expect(result).toHaveLength(8);
		expect(new Set(result.map((x) => x.game_index))).toEqual(new Set([0, 1, 2, 3, 4]));
		for (let i = 0; i < 5; i++)
			expect(result.filter((x) => x.game_index === i).length).toBeLessThanOrEqual(MAX_PER_GAME);
		for (const m of markets) expect(result.filter((x) => x.market === m).length).toBeLessThanOrEqual(MAX_PER_MARKET);
		expect(new Set(result.map((x) => `${x.team}|${x.player}`)).size).toBe(result.length);
	});

	test("historical screening and stale exclusion", () => {
		const unready = game(0, [player("Stale", "sog2")], "stale_or_incomplete");
		const bad = player("Incomplete", "sog2");
		bad.l10_games = 8;
		const eligible = game(1, [bad, player("Verified", "points1", "history")]);
		const output = shortlist([unready, eligible]);
		expect(output).toHaveLength(1);
		expect(output[0].player).toBe("Verified");
		expect(output[0].game_index).toBe(1);
	});

	test("evidence tier before momentum", () => {
		const row = game(0, [
			player("MomentumOnly", "points1", "mixed", "rising", 10),
			player("EvidenceFirst", "assists1", "aligned", "stable", 8),
		]);
		expect(shortlist([row])[0].player).toBe("EvidenceFirst");
	});

	test("never fabricates empty slate", () => {
		expect(shortlist([])).toEqual([]);
		expect(shortlist([game(0, [])])).toEqual([]);
	});

	test("no duplicate player across markets", () => {
		const output = shortlist([game(0, [player("SameName", "sog2"), player("SameName", "points1")])]);
		expect(output).toHaveLength(1);
	});
});
