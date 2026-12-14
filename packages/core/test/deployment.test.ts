import { describe, expect, test } from "bun:test";
import { abbreviatedKey, boxscoreTeamRows, gatherDeployment, summarizeUsage, toiMinutes } from "../src/deployment.ts";
import { SourceFetchError } from "../src/errors.ts";
import type { PipelineContext } from "../src/fetcher.ts";
import type { CollectorSnapshot } from "../src/schemas/derived.ts";
import type { NhlBoxscore } from "../src/schemas/sources.ts";

const box = (gid: string) =>
	({
		id: Number(gid),
		gameState: "OFF",
		awayTeam: { abbrev: "EDM" },
		homeTeam: { abbrev: "PHI" },
		playerByGameStats: {
			awayTeam: {
				forwards: [{ playerId: 8478402, name: { default: "C. McDavid" }, toi: "22:30", shifts: 25 }],
				defense: [] as Record<string, unknown>[],
			},
			homeTeam: {
				forwards: [{ playerId: 8479000, name: { default: "T. Konecny" }, toi: "20:15", shifts: 22 }],
				defense: [] as Record<string, unknown>[],
			},
		},
	}) satisfies NhlBoxscore;

describe("Official deployment", () => {
	test("player match and valid toi", () => {
		expect(abbreviatedKey("Connor McDavid")).toBe("c:mcdavid");
		expect(abbreviatedKey("C. McDavid")).toBe("c:mcdavid");
		expect(toiMinutes("22:30")).toBe(22.5);
		expect(toiMinutes("30:70")).toBeNull();
		expect(boxscoreTeamRows(box("2026020300"), "EDM")["c:mcdavid"]?.minutes).toBe(22.5);
	});

	test("no fake complete window and delta", () => {
		const ids = Array.from({ length: 10 }, (_, i) => String(i));
		const rows = ids.map((x, i) => ({ game_id: x, minutes: 14 + i, shifts: 20 + i })).filter((_, i) => i !== 2);
		const summary = summarizeUsage(rows, ids);
		expect(summary.games_available).toBe(9);
		expect(summary.recent_5_team_games_appearances).toBe(5);
		expect(summary.prior_5_team_games_appearances).toBe(4);
		expect(summary.toi_recent_change_min).toBeCloseTo(5.0, 2);
		expect(summarizeUsage(rows.slice(0, 2), ids).toi_recent_change_min).toBeNull();
	});

	test("gather only unambiguous team matches", async () => {
		const ids = Array.from({ length: 10 }, (_, i) => String(2026020300 + i));
		const snapshot = {
			players: [{ player: "Connor McDavid", latest_team: "EDM", source_player_id: "4725" }],
			teams: { EDM: { l10: { game_ids: ids } } },
		} as unknown as CollectorSnapshot;
		const ctx: PipelineContext = {
			fetch: async (url) => {
				if (!url.endsWith("/boxscore")) throw new SourceFetchError(`unexpected network access: ${url}`, url);
				return new TextEncoder().encode(JSON.stringify(box(url.split("/").at(-2) as string)));
			},
			sleep: async () => {},
			now: () => new Date("2026-11-15T18:00:00Z"),
		};
		const result = await gatherDeployment(ctx, snapshot, [{ away: "EDM", home: "PHI" }], { pauseMs: 0 });
		expect(result.audit).toMatchObject({ games_downloaded: 10 });
		const usage = result.players["EDM:4725"];
		expect(usage.games_available).toBe(10);
		expect(usage.avg_toi_last5_team_games_min).toBe(22.5);
	});

	test("duplicate short name rejected", () => {
		const payload = box("2026020300");
		payload.playerByGameStats.awayTeam.defense.push({
			playerId: 999,
			name: { default: "C. McDavid" },
			toi: "10:00",
			shifts: 12,
		});
		expect(boxscoreTeamRows(payload, "EDM")["c:mcdavid"]).toBeNull();
	});
});
