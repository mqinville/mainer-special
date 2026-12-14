import { describe, expect, test } from "bun:test";
import { SourceFetchError } from "../src/errors.ts";
import type { PipelineContext } from "../src/fetcher.ts";
import { collectTeamAssets, parseLastTen } from "../src/team-assets.ts";

const fixture = (n = 10) => ({
	games: Array.from({ length: n }, (_, i) => {
		const awayWins = i % 3 === 0;
		return {
			id: 2026020010 + i,
			gameType: 2,
			gameDate: `2026-10-${String(i + 1).padStart(2, "0")}`,
			gameState: "OFF",
			awayTeam: { abbrev: "EDM", score: awayWins ? 4 : 2 },
			homeTeam: { abbrev: "PHI", score: awayWins ? 2 : 3 },
			gameOutcome: { lastPeriodType: i % 3 === 1 ? "OT" : "REG" },
		};
	}),
});

describe("Team assets", () => {
	test("last ten distinguishes regulation loss and ot loss", () => {
		const rows = parseLastTen(fixture(), "EDM", "2026-11-15");
		expect(rows).toHaveLength(10);
		expect(rows?.[0].result).toBe("W");
		expect(rows?.[1].result).toBe("OTL");
		expect(rows?.[2].result).toBe("L");
	});

	test("no fabricated ten when schedule short", () => {
		expect(parseLastTen(fixture(9), "EDM", "2026-11-15")).toBeNull();
	});

	test("slate day does not leak into pregame form", () => {
		const payload = fixture();
		payload.games.push({
			id: 2026020999,
			gameType: 2,
			gameDate: "2026-11-15",
			gameState: "OFF",
			awayTeam: { abbrev: "EDM", score: 5 },
			homeTeam: { abbrev: "PHI", score: 2 },
			gameOutcome: { lastPeriodType: "REG" },
		});
		const rows = parseLastTen(payload, "EDM", "2026-11-15");
		expect(rows).toHaveLength(10);
		expect(rows?.map((g) => g.game_id)).not.toContain("2026020999");
	});

	test("logo asset bundled as base64", async () => {
		const svg = new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"><circle r="2"/></svg>');
		const ctx: PipelineContext = {
			fetch: async (url) => {
				if (url.endsWith(".svg")) return svg;
				if (url.includes("/club-schedule-season/")) return new TextEncoder().encode(JSON.stringify(fixture()));
				throw new SourceFetchError(`unexpected network access: ${url}`, url);
			},
			sleep: async () => {},
			now: () => new Date("2026-11-15T18:00:00Z"),
		};
		const assets = await collectTeamAssets(ctx, ["EDM"], "2026", "2026-11-15");
		expect(assets.teams.EDM).toHaveLength(10);
		expect(assets.logo_assets.EDM.startsWith("data:image/svg+xml;base64,")).toBe(true);
		expect(assets.audit.logos_ok).toEqual(["EDM"]);
	});
});
