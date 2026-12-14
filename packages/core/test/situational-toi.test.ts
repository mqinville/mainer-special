import { describe, expect, test } from "bun:test";
import type { UsageRecord } from "../src/deployment.ts";
import { ValueError } from "../src/errors.ts";
import type { CsvRow } from "../src/schemas/sources.ts";
import { attachSplit, parseTeamSkaterToi, situationKey } from "../src/situational-toi.ts";

const records = (gid = "2026020100", pp = 120, es = 900): CsvRow[] => [
	{ playerId: "8478402", gameId: gid, playerTeam: "EDM", situation: "5on5", icetime: String(es) },
	{ playerId: "8478402", gameId: gid, playerTeam: "EDM", situation: "5on4", icetime: String(pp) },
	{ playerId: "8478402", gameId: gid, playerTeam: "EDM", situation: "all", icetime: "1400" },
];

const appearances = (ids: string[]): Partial<UsageRecord> => ({
	_appearances: ids.map((g) => ({ game_id: g, nhl_player_id: 8478402, minutes: 0, shifts: 0 })),
});

describe("Situational TOI", () => {
	test("parse both strengths by exact id", () => {
		const x = parseTeamSkaterToi(records(), "EDM", new Set(["2026020100"]));
		expect(x.get(situationKey("2026020100", "8478402"))?.even_strength_5v5).toBe(900);
		expect(x.get(situationKey("2026020100", "8478402"))?.power_play_5v4).toBe(120);
	});

	test("duplicate rejected", () => {
		const rows = [...records(), ...records().slice(0, 1)];
		expect(() => parseTeamSkaterToi(rows, "EDM", new Set(["2026020100"]))).toThrow(ValueError);
		expect(() => parseTeamSkaterToi(rows, "EDM", new Set(["2026020100"]))).toThrow(/Duplicate/);
	});

	test("partial coverage is unavailable not zero", () => {
		const x = attachSplit(
			appearances(["2026020100"]),
			"EDM",
			parseTeamSkaterToi(records(), "EDM", new Set(["2026020100"])),
			Array.from({ length: 10 }, (_, i) => String(2026020095 + i)),
		);
		expect(x.avg_pp_5v4_toi_last5_min).toBeNull();
	});

	test("full three game coverage", () => {
		const ids = Array.from({ length: 10 }, (_, i) => String(2026020100 + i));
		const rows = ids.flatMap((g) => records(g));
		const split = attachSplit(appearances(ids), "EDM", parseTeamSkaterToi(rows, "EDM", new Set(ids)), ids);
		expect(split.situational_recent_appearances).toBe(5);
		expect(split.avg_5v5_toi_last5_min).toBe(15.0);
		expect(split.avg_pp_5v4_toi_last5_min).toBe(2.0);
	});
});
