import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
	AuditReportSchema,
	BacktestReportSchema,
	CoachingLibrarySchema,
	CollectorSnapshotSchema,
	MatchupFeedSchema,
	PregameArchiveSchema,
} from "@mainer/core/schemas/derived";
import { DEFAULT_DATA_DIR, LEGACY_FILES, legacyArchiveFiles, readLegacyJson } from "../src/import-legacy.ts";
import { archive, candidate } from "./fixtures.ts";

describe("Legacy file discovery", () => {
	let dir = "";

	beforeAll(async () => {
		dir = await mkdtemp(join(tmpdir(), "mainer-legacy-"));
		await mkdir(join(dir, "pregame_archive"));
		for (const name of ["1999-01-02.json", "1999-01-01.json", "notes.json", "1999-1-3.json"]) {
			await writeFile(join(dir, "pregame_archive", name), JSON.stringify(archive(name.slice(0, 10), [candidate()])));
		}
		await writeFile(join(dir, "broken.json"), JSON.stringify({ schema_version: "mainer-pregame-v0" }));
	});

	afterAll(async () => {
		await rm(dir, { recursive: true, force: true });
	});

	test("only YYYY-MM-DD.json archives are imported, in day order", async () => {
		const files = await legacyArchiveFiles(dir);
		expect(files.map((file) => file.slice(-15))).toEqual(["1999-01-01.json", "1999-01-02.json"]);
	});

	test("a missing archive folder imports nothing", async () => {
		expect(await legacyArchiveFiles(join(dir, "absent"))).toEqual([]);
	});

	test("a missing legacy file reads as null; a present one is schema validated", async () => {
		expect(await readLegacyJson(PregameArchiveSchema, join(dir, "absent.json"))).toBeNull();
		const loaded = await readLegacyJson(PregameArchiveSchema, join(dir, "pregame_archive", "1999-01-01.json"));
		expect(loaded?.candidates).toHaveLength(1);
		await expect(readLegacyJson(PregameArchiveSchema, join(dir, "broken.json"))).rejects.toThrow("schema issue");
	});
});

describe("Frozen legacy-data directory", () => {
	const frozen = join(import.meta.dir, "..", "..", "..", DEFAULT_DATA_DIR);

	test("holds every file the default import reads, schema valid", async () => {
		const read = {
			snapshot: await readLegacyJson(CollectorSnapshotSchema, join(frozen, LEGACY_FILES.snapshot)),
			audit: await readLegacyJson(AuditReportSchema, join(frozen, LEGACY_FILES.audit)),
			matchups: await readLegacyJson(MatchupFeedSchema, join(frozen, LEGACY_FILES.matchups)),
			backtest: await readLegacyJson(BacktestReportSchema, join(frozen, LEGACY_FILES.backtest)),
			coaching: await readLegacyJson(CoachingLibrarySchema, join(frozen, LEGACY_FILES.coaching)),
		};
		for (const [name, value] of Object.entries(read))
			expect({ name, present: value !== null }).toEqual({ name, present: true });
		const archives = await legacyArchiveFiles(frozen);
		expect(archives.length).toBeGreaterThan(0);
		for (const file of archives) expect(await readLegacyJson(PregameArchiveSchema, file)).not.toBeNull();
	});
});
