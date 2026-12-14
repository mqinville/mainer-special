import { describe, expect, test } from "bun:test";
import { fixtureDir, loadExpected, replayContext } from "../../fixtures/replay.ts";
import { buildMatchupResearch } from "../../src/pipelines/matchups.ts";
import type { CollectorSnapshot } from "../../src/schemas/derived.ts";

const dir = fixtureDir("2026-12-13");
const day = "2026-12-13";
/**
 * Both sides go through JSON.stringify: it drops undefined keys and writes -0 as 0
 * (Python's json.dumps writes -0.0, which JSON.parse keeps as -0; toEqual would
 * otherwise distinguish the two zeros, which no JSON consumer can observe).
 */
const plain = (value: unknown) => JSON.parse(JSON.stringify(value));

describe("Matchup research golden parity (2026-12-13 fixture)", () => {
	test("pregame research equals matchups.json", async () => {
		const misses: string[] = [];
		const snapshot = loadExpected<CollectorSnapshot>(dir, "latest");
		const feed = await buildMatchupResearch(replayContext(dir, misses), { snapshot, day, fullSlate: false });
		expect(misses).toEqual([]);
		expect(plain(feed)).toEqual(plain(loadExpected(dir, "matchups")));
	});

	test("full-slate research equals hobby_matchups.json", async () => {
		const misses: string[] = [];
		const snapshot = loadExpected<CollectorSnapshot>(dir, "hobby_latest");
		const feed = await buildMatchupResearch(replayContext(dir, misses), { snapshot, day, fullSlate: true });
		expect(misses).toEqual([]);
		expect(plain(feed)).toEqual(plain(loadExpected(dir, "hobby_matchups")));
	});
});
