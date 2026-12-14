import { describe, expect, test } from "bun:test";
import { fixtureDir, loadExpected, replayContext } from "../../fixtures/replay.ts";
import { auditSnapshot } from "../../src/audit.ts";
import { buildSnapshot } from "../../src/pipelines/snapshot.ts";

const dir = fixtureDir("2026-12-13");
/** Both sides go through JSON.stringify so undefined keys and -0/0 normalize identically. */
const plain = (value: unknown) => JSON.parse(JSON.stringify(value));

describe("Collector golden parity (2026-12-13 fixture)", () => {
	test("pregame snapshot as of the slate day equals latest.json", async () => {
		const misses: string[] = [];
		const { snapshot } = await buildSnapshot(replayContext(dir, misses), { season: "2026", asOf: "2026-12-13" });
		expect(misses).toEqual([]);
		expect(plain(snapshot)).toEqual(plain(loadExpected(dir, "latest")));
	});

	test("audit of the expected snapshot equals audit.json", () => {
		expect(plain(auditSnapshot(loadExpected(dir, "latest")))).toEqual(plain(loadExpected(dir, "audit")));
	});

	test("hobby snapshot with a prior-day cutoff equals hobby_latest.json", async () => {
		const misses: string[] = [];
		const { snapshot } = await buildSnapshot(replayContext(dir, misses), { season: "2026", asOf: "2026-12-12" });
		expect(misses).toEqual([]);
		expect(plain(snapshot)).toEqual(plain(loadExpected(dir, "hobby_latest")));
	});
});
