import { describe, expect, test } from "bun:test";
import { readdirSync } from "node:fs";
import { join } from "node:path";
import { fixtureDir, loadExpected, loadInput, replayContext } from "../../fixtures/replay.ts";
import { runBacktest } from "../../src/pipelines/backtest.ts";
import type { CollectorSnapshot, MatchupFeed, PregameArchive } from "../../src/schemas/derived.ts";

const day = "2026-12-13";
const dir = fixtureDir(day);
/** Both sides go through JSON.stringify so undefined keys and -0/0 normalize identically. */
const plain = (value: unknown) => JSON.parse(JSON.stringify(value));

describe("Backtest golden parity (2026-12-13 fixture)", () => {
	test("freeze + settlement equal pregame_archive_2026-12-13.json and backtest_results.json", async () => {
		const misses: string[] = [];
		const archives = readdirSync(join(dir, "inputs", "pregame_archive"))
			.filter((name) => /^\d{4}-\d{2}-\d{2}\.json$/.test(name))
			.sort()
			.map((name) => loadInput<PregameArchive>(dir, `pregame_archive/${name}`));
		const run = await runBacktest(replayContext(dir, misses), {
			feed: loadExpected<MatchupFeed>(dir, "matchups"),
			snapshot: loadExpected<CollectorSnapshot>(dir, "latest"),
			archives,
			priorVerifiedFinalIds: [],
		});
		expect(misses).toEqual([]);
		expect(plain(run.created)).toEqual(plain(loadExpected(dir, "pregame_archive_2026-12-13")));
		expect(plain(run.report)).toEqual(plain(loadExpected(dir, "backtest_results")));
	});
});
