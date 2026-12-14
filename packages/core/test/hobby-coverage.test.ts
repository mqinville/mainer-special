import { describe, expect, test } from "bun:test";
import { ValueError } from "../src/errors.ts";
import { coverageKeys, requireNondegrading } from "../src/hobby-coverage.ts";

// Expected values were produced by the legacy scripts/hobby_coverage.py on the same payload.

interface Envelope {
	slate_date_eastern: string;
	briefing: { games: Record<string, unknown>[]; lineup_profiles: unknown; coaching_profiles: unknown };
}

const published = (): Envelope => ({
	slate_date_eastern: "2026-11-17",
	briefing: {
		games: [
			{
				game: { id: 2026020001, away: "LAK", home: "BOS" },
				away_team: { l10: { cf60: 0, x: null, y: "" } },
				last10_form: { away: [{ game_id: "1" }], home: [] },
				player_opportunities: {
					LAK: [
						{
							player: "A",
							source_player_id: "9",
							market: "sog2",
							l10_hits: 7,
							l5_hits: null,
							deployment: { toi: 12.5 },
						},
					],
				},
			},
		],
		lineup_profiles: { teams: { LAK: { goalies: ["G"] } } },
		coaching_profiles: { teams: { BOS: { name: "Coach" } } },
	},
});

describe("HobbyCoverage", () => {
	test("coverage keys list every populated evidence path; zero counts, null and empty strings do not", () => {
		expect(coverageKeys(published())).toEqual(
			[
				["2026020001", "LAK", "BOS", "LAK", "9", "sog2", "deployment", "toi"],
				["2026020001", "LAK", "BOS", "LAK", "9", "sog2", "l10_hits"],
				["2026020001", "LAK", "BOS", "away_team", "l10", "cf60"],
				["2026020001", "LAK", "BOS", "last10_form", "away", 0, "game_id"],
				["2026020001", "LAK", "BOS", "schedule"],
				["coaching_profiles", "BOS", "name"],
				["lineup_profiles", "LAK", "goalies", 0],
			]
				.map((path) => JSON.stringify(path))
				.sort(),
		);
	});

	test("a same-day candidate that loses evidence is refused with per-group counts", () => {
		const candidate = published();
		candidate.briefing.lineup_profiles = {};
		candidate.briefing.games[0].player_opportunities = {};
		expect(() => requireNondegrading(published(), candidate)).toThrow(ValueError);
		// Python printed the groups in set-iteration (hash-randomized) order; the port is deterministic
		// (groups in the order their first lost key appears in the sorted coverage keys).
		expect(() => requireNondegrading(published(), candidate)).toThrow(
			"Keeping published hobby briefing: candidate lost same-day evidence {'LAK': 2, 'lineup_profiles': 1}",
		);
	});

	test("an older candidate is refused and a newer day may replace anything", () => {
		expect(() => requireNondegrading({ ...published(), slate_date_eastern: "2026-11-18" }, published())).toThrow(
			"Published hobby slate is newer than the upload candidate",
		);
		requireNondegrading(published(), { slate_date_eastern: "2026-11-18", briefing: { games: [] } });
	});
});
