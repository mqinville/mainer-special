import { describe, expect, test } from "bun:test";
import { discover, parseSkaters, parseTeamGames, playerWindows, teamWindow } from "../src/collect.ts";
import { ValueError } from "../src/errors.ts";
import { pyRound } from "../src/py.ts";
import type { CsvRow } from "../src/schemas/sources.ts";

const pad = (i: number) => String(i).padStart(2, "0");

describe("Collector", () => {
	test("discovery selects newest actual release", () => {
		const entries = [
			{
				name: "NHL_skaters_game_log_2026-27_as_of_2026-11-14.csv",
				sha: "a",
				download_url: "https://example.com/old",
			},
			{
				name: "NHL_skaters_game_log_2026-27_as_of_2026-11-15.csv",
				sha: "b",
				download_url: "https://example.com/new",
			},
		];
		expect(discover(entries, "NHL_skaters", "2026-27").url).toBe("https://example.com/new");
	});

	test("points and l10", () => {
		const rows: CsvRow[] = Array.from({ length: 10 }, (_, k) => {
			const i = k + 1;
			return {
				Date: `2026-11-${pad(i)}`,
				Player: "Demo Player",
				ID: "1",
				Team: "TB",
				Opp: "DET",
				Season: "2026-27",
				Assists: i % 2 ? "1" : "0",
				"Blocked Shots": "2",
				Goals: "0",
				Shots: "3",
				Pos: "D",
			};
		});
		const parsed = parseSkaters(rows, "2026-27", "2026-11-15");
		expect(parsed[0].team).toBe("TBL");
		const player = playerWindows(parsed)[0];
		expect(player.l10?.sog2.hits).toBe(10);
		expect(player.l10?.points1.hits).toBe(5);
		expect(player.l10?.assists1.hits).toBe(5);
	});

	const single: CsvRow = {
		Date: "2026-11-14",
		Player: "Demo Player",
		ID: "1",
		Team: "TB",
		Opp: "DET",
		Season: "2026-27",
		Assists: "1",
		"Blocked Shots": "1",
		Goals: "0",
		Shots: "3",
	};

	test("Montreal and New Jersey provider codes become NHL codes for team and opponent", () => {
		const parsed = parseSkaters(
			[
				{ ...single, Team: "MON", Opp: "NJ" },
				{ ...single, ID: "2", Team: "NJ", Opp: "MON" },
			],
			"2026-27",
			"2026-11-15",
		);
		expect(parsed.map((r) => [r.team, r.opponent])).toEqual([
			["MTL", "NJD"],
			["NJD", "MTL"],
		]);
		expect(playerWindows(parsed).map((p) => p.latest_team)).toEqual(["MTL", "NJD"]);
	});

	test("duplicate rejected", () => {
		expect(() => parseSkaters([single, single], "2026-27", "2026-11-15")).toThrow(ValueError);
		expect(() => parseSkaters([single, single], "2026-27", "2026-11-15")).toThrow(/Duplicate/);
	});

	test("incomplete l10 is null", () => {
		expect(playerWindows(parseSkaters([single], "2026-27", "2026-11-15"))[0].l10).toBeNull();
	});

	test("5v5 rate is time weighted and rejects missing", () => {
		const rows: CsvRow[] = Array.from({ length: 10 }, (_, k) => {
			const i = k + 1;
			return {
				gameId: String(i),
				gameDate: `202611${pad(i)}`,
				season: "2026",
				situation: "5on5",
				position: "Team Level",
				iceTime: "3000",
				xGoalsFor: "2",
				xGoalsAgainst: "1",
				shotAttemptsFor: "40",
				shotAttemptsAgainst: "30",
				unblockedShotAttemptsFor: "30",
				unblockedShotAttemptsAgainst: "20",
				highDangerShotsFor: "5",
				highDangerShotsAgainst: "3",
				xGoalsPercentage: "0.667",
				corsiPercentage: "0.571",
				fenwickPercentage: "0.6",
			};
		});
		const games = parseTeamGames(rows, "ANA", "2026", "2026-11-15");
		const l10 = teamWindow(games, 10);
		expect(l10?.xgf60).toBe(2.4);
		expect(l10?.xg_share).toBe(pyRound(2 / 3, 4));
		expect(l10?.games).toBe(10);
		expect(teamWindow(games.slice(0, 4), 5)).toBeNull();
	});

	const teamRow: CsvRow = {
		gameId: "2026020010",
		gameDate: "20261014",
		season: "2026",
		situation: "5on5",
		position: "Team Level",
		icetime: "3000",
		xGoalsFor: "2",
		xGoalsAgainst: "1",
		shotAttemptsFor: "40",
		shotAttemptsAgainst: "30",
		unblockedShotAttemptsFor: "30",
		unblockedShotAttemptsAgainst: "20",
		highDangerShotsFor: "5",
		highDangerShotsAgainst: "3",
	};

	test("player style icetime alias", () => {
		const games = parseTeamGames([teamRow], "ANA", "2026", "2026-11-15");
		expect(games[0].seconds).toBe(3000);
	});

	test("a malformed 5v5 game id is a ValueError, so only that team becomes unavailable", () => {
		for (const gameId of ["", "abc", "2026020010.0", "99999999999999999999"]) {
			const parse = () => parseTeamGames([{ ...teamRow, gameId }], "ANA", "2026", "2026-11-15");
			expect(parse).toThrow(ValueError);
			expect(parse).toThrow("Invalid 5v5 game id for ANA");
		}
	});
});
