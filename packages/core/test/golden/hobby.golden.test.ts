import { describe, expect, test } from "bun:test";
import { fixtureDir, loadExpected, loadInput, replayContext } from "../../fixtures/replay.ts";
import { buildHobbySlate, type HobbySteps } from "../../src/pipelines/hobby.ts";
import type { CoachingLibrary, CollectorSnapshot, MatchupFeed } from "../../src/schemas/derived.ts";

const day = "2026-12-13";
const dir = fixtureDir(day);
const coachingLibrary = loadInput<CoachingLibrary>(dir, "data/verified_coaching_library.json");

/**
 * JSON round-trip on both sides (drops undefined keys, -0 -> 0). The briefing's
 * team_asset_audit form_ok/logos_ok lists are sorted on both sides: Python built
 * them in ThreadPoolExecutor completion order (nondeterministic); the port merges
 * in sorted club order.
 */
function normalize(value: unknown): unknown {
	const out = JSON.parse(JSON.stringify(value));
	const audit = out?.briefing?.team_asset_audit;
	if (audit) for (const key of ["form_ok", "logos_ok"]) if (Array.isArray(audit[key])) audit[key].sort();
	return out;
}

const stubbedSteps: HobbySteps = {
	buildSnapshot: async (_ctx, options) => {
		expect(options).toEqual({ season: "2026", asOf: "2026-12-12" });
		return { snapshot: loadExpected<CollectorSnapshot>(dir, "hobby_latest") };
	},
	buildMatchupResearch: async (_ctx, options) => {
		expect(options.fullSlate).toBe(true);
		expect(options.day).toBe(day);
		return loadExpected<MatchupFeed>(dir, "hobby_matchups");
	},
};

async function runAndCompare(steps?: HobbySteps) {
	const misses: string[] = [];
	const result = await buildHobbySlate(replayContext(dir, misses), { day, coachingLibrary, steps });
	expect(misses).toEqual([]);
	expect(normalize(result.briefing)).toEqual(normalize(loadExpected(dir, "hobby_briefing")));
	expect(JSON.parse(JSON.stringify(result.lineupAudit))).toEqual(loadExpected(dir, "hobby_lineup_audit"));
	return result;
}

describe("Hobby briefing golden parity", () => {
	test("2026-12-13 with stubbed snapshot/research equals hobby_briefing.json and hobby_lineup_audit.json", async () => {
		await runAndCompare(stubbedSteps);
	});

	test("2026-12-13 end to end with the real snapshot and research pipelines", async () => {
		const result = await runAndCompare();
		const plain = (value: unknown) => JSON.parse(JSON.stringify(value));
		expect(plain(result.snapshot)).toEqual(plain(loadExpected(dir, "hobby_latest")));
		expect(plain(result.research)).toEqual(plain(loadExpected(dir, "hobby_matchups")));
	});

	test("2026-11-20 official no-game day equals hobby_briefing.json", async () => {
		const empty = fixtureDir("2026-11-20");
		const misses: string[] = [];
		const result = await buildHobbySlate(replayContext(empty, misses), {
			day: "2026-11-20",
			coachingLibrary: loadInput<CoachingLibrary>(empty, "data/verified_coaching_library.json"),
		});
		expect(misses).toEqual([]);
		expect(normalize(result.briefing)).toEqual(normalize(loadExpected(empty, "hobby_briefing")));
		expect(result.snapshot).toBeNull();
		expect(result.lineupAudit).toBeNull();
	});
});
