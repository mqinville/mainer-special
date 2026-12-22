/**
 * Database tests: run only when MAINER_DB_TEST_URL points at a migrated
 * database. Pregame archives are immutable, so each run freezes fresh
 * far-past fake days (before 2000) and leaves them; every deletable row the
 * tests create is removed afterwards.
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { cp, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { addDays } from "@mainer/core/time";
import { eq, inArray, lt } from "drizzle-orm";
import type { Sql } from "postgres";
import { createDb, type Database } from "../src/client.ts";
import { DEFAULT_DATA_DIR, importLegacy } from "../src/import-legacy.ts";
import {
	finishRun,
	getCurrentResearch,
	getSnapshotByAsOf,
	insertPregameArchive,
	loadPregameArchives,
	loadVerifiedFinalGameIds,
	recordFetches,
	saveCollectorSnapshot,
	saveHobbyBriefing,
	saveMatchupResearch,
	saveSettlements,
	saveVerifiedFinalGames,
	startRun,
} from "../src/repo.ts";
import {
	collectorSnapshots,
	hobbyBriefings,
	ingestRuns,
	matchupResearch,
	pregameArchive,
	researchCurrent,
	settlements,
	sourceFetches,
	verifiedFinalGames,
} from "../src/schema.ts";
import { archive, candidate, feed, game, hobby, settled, snapshot } from "./fixtures.ts";

const URL = process.env.MAINER_DB_TEST_URL;
const RESEARCH_DAY = "1900-01-01";

describe.skipIf(!URL)("Repository against Postgres", () => {
	let db: Database;
	let client: Sql;
	const runs: string[] = [];

	async function cleanResearch() {
		await db.delete(researchCurrent).where(eq(researchCurrent.slateDay, RESEARCH_DAY));
		await db.delete(matchupResearch).where(eq(matchupResearch.slateDay, RESEARCH_DAY));
		await db.delete(hobbyBriefings).where(eq(hobbyBriefings.slateDay, RESEARCH_DAY));
		await db.delete(collectorSnapshots).where(eq(collectorSnapshots.asOf, RESEARCH_DAY));
	}

	/** Next never-used fake archive day before 2000. */
	async function freshArchiveDay(): Promise<string> {
		const rows = await db
			.select({ day: pregameArchive.slateDay })
			.from(pregameArchive)
			.where(lt(pregameArchive.slateDay, "2000-01-01"));
		const used = new Set(rows.map((row) => row.day));
		let day = "1999-01-01";
		while (used.has(day)) day = addDays(day, 1);
		return day;
	}

	beforeAll(async () => {
		({ db, sql: client } = createDb(URL, 2));
		await cleanResearch();
	});

	afterAll(async () => {
		await cleanResearch();
		if (runs.length) {
			await db.delete(settlements).where(inArray(settlements.runId, runs));
			await db.delete(sourceFetches).where(inArray(sourceFetches.runId, runs));
			await db.delete(ingestRuns).where(inArray(ingestRuns.id, runs));
		}
		await client.end();
	});

	test("runs record their outcome and fetches map each url to its latest row", async () => {
		const runId = await startRun(db, { kind: "snapshot", slateDay: "1999-01-01", offline: true, args: { test: true } });
		runs.push(runId);
		const base = {
			sourceKind: "nhl_score" as const,
			httpStatus: 200,
			status: "ok" as const,
			sha256: null,
			bytes: 10,
			releaseDate: null,
			latestGameDate: null,
			error: null,
		};
		const ids = await recordFetches(db, runId, [
			{ ...base, url: "https://example.test/a", retrievedAt: "1999-01-01T00:00:02Z" },
			{ ...base, url: "https://example.test/a", retrievedAt: "1999-01-01T00:00:01Z" },
			{ ...base, url: "https://example.test/b", retrievedAt: "1999-01-01T00:00:00Z" },
		]);
		const stored = await db
			.select({ id: sourceFetches.id, at: sourceFetches.retrievedAt })
			.from(sourceFetches)
			.where(eq(sourceFetches.id, ids.get("https://example.test/a") ?? -1));
		expect(Date.parse(stored[0].at)).toBe(Date.parse("1999-01-01T00:00:02Z"));
		expect(ids.size).toBe(2);
		await finishRun(db, runId, { status: "succeeded", summary: { ok: 1 } });
		const [run] = await db.select().from(ingestRuns).where(eq(ingestRuns.id, runId));
		expect(run).toMatchObject({ status: "succeeded", summary: { ok: 1 }, error: null });
		expect(run.finishedAt).not.toBeNull();
	});

	test("collector snapshots are idempotent on as_of + generated_at and read back validated", async () => {
		const gate = { publishable: false, moneyTeamsOk: 1, playerCount: 0 };
		const first = await saveCollectorSnapshot(
			db,
			null,
			snapshot(RESEARCH_DAY, "1900-01-01T05:00:00.123456+00:00"),
			gate,
		);
		const again = await saveCollectorSnapshot(
			db,
			null,
			snapshot(RESEARCH_DAY, "1900-01-01T05:00:00.123456+00:00"),
			gate,
		);
		const later = await saveCollectorSnapshot(db, null, snapshot(RESEARCH_DAY, "1900-01-01T06:00:00+00:00"), gate);
		expect(again).toBe(first);
		expect(later).not.toBe(first);
		expect((await getSnapshotByAsOf(db, RESEARCH_DAY))?.audit.generated_at_utc).toBe("1900-01-01T06:00:00+00:00");
		const [{ kind }] = await client`SELECT jsonb_typeof(payload) AS kind FROM collector_snapshots WHERE id = ${first}`;
		expect(kind).toBe("object");
	});

	test("the pregame archive is first-freeze-wins and rejects update, delete and late candidates", async () => {
		const day = await freshArchiveDay();
		const original = archive(day, [candidate(), candidate({ source_player_id: "9002", market: "points1" })]);
		expect(await insertPregameArchive(db, original)).toEqual({ created: true });
		expect(await insertPregameArchive(db, archive(day, [candidate({ player: "Rewritten" })]))).toEqual({
			created: false,
		});
		const stored = (await loadPregameArchives(db)).find((item) => item.slate_date_eastern === day);
		expect(stored).toEqual(original);

		// postgres-js queries are lazy thenables: execute() starts them so `rejects` sees a settled promise.
		await expect(client`UPDATE pregame_archive SET method = 'x' WHERE slate_day = ${day}`.execute()).rejects.toThrow(
			"pregame archive is immutable",
		);
		await expect(client`UPDATE pregame_candidates SET game_id = 1 WHERE slate_day = ${day}`.execute()).rejects.toThrow(
			"pregame archive is immutable",
		);
		await expect(client`DELETE FROM pregame_candidates WHERE slate_day = ${day}`.execute()).rejects.toThrow(
			"pregame archive is immutable",
		);
		await expect(
			client`INSERT INTO pregame_candidates (slate_day, ordinal, game_id, start_utc, team, away_team, home_team, player,
				source_player_id, market, l10_hits, l10_games)
				VALUES (${day}, 9, '1', now(), 'MTL', 'MTL', 'TOR', 'Late', '1', 'sog2', 1, 10)`.execute(),
		).rejects.toThrow("can only be inserted with their archive");
	});

	test("verified final games keep the documents' text ids over a bigint column", async () => {
		const ids = ["1998020001", "1998020002"];
		const numbers = ids.map(Number);
		try {
			await db.delete(verifiedFinalGames).where(inArray(verifiedFinalGames.gameId, numbers));
			expect(await saveVerifiedFinalGames(db, [...ids, ids[0]])).toBe(2);
			expect(await saveVerifiedFinalGames(db, ids)).toBe(0);
			expect((await loadVerifiedFinalGameIds(db)).filter((id) => ids.includes(id))).toEqual(ids);
			await expect(saveVerifiedFinalGames(db, ["abc"])).rejects.toThrow('Invalid NHL game id: "abc"');
		} finally {
			await db.delete(verifiedFinalGames).where(inArray(verifiedFinalGames.gameId, numbers));
		}
	});

	test("settlements upsert per frozen ordinal and never regress to an earlier through date", async () => {
		const runId = await startRun(db, { kind: "backtest", offline: true, args: {} });
		runs.push(runId);
		const day = await freshArchiveDay();
		const first = candidate();
		const second = candidate({ source_player_id: "9002", market: "points1" });
		await insertPregameArchive(db, archive(day, [first, second]));
		const pending = await saveSettlements(db, runId, day, [
			settled(day, second, { status: "pending", hit: null, actual: null, reason: null }),
			settled("1998-01-01", first),
		]);
		expect(pending.saved).toBe(1);
		expect(pending.unmatched.map((entry) => entry.slate_date_eastern)).toEqual(["1998-01-01"]);
		expect((await saveSettlements(db, runId, addDays(day, 1), [settled(day, second)])).saved).toBe(1);
		expect(
			(await saveSettlements(db, runId, day, [settled(day, second, { status: "miss", hit: false, actual: 0 })])).saved,
		).toBe(0);
		const rows = await db.select().from(settlements).where(eq(settlements.slateDay, day));
		expect(rows.map((row) => [row.ordinal, row.status, row.actual, row.throughDate])).toEqual([
			[1, "hit", 3, addDays(day, 1)],
		]);
	});

	test("pregame promotion is non-degrading and never replaces newer research with older", async () => {
		const full = feed(RESEARCH_DAY, "1900-01-01T10:00:00+00:00", [game("1", "https://logo/MTL.svg")]);
		const first = await saveMatchupResearch(db, null, full, "pregame", { promote: true });
		expect(first.promoted).toBe(true);
		expect(await saveMatchupResearch(db, null, full, "pregame", { promote: true })).toEqual(first);

		const degraded = feed(RESEARCH_DAY, "1900-01-01T11:00:00+00:00", [game("1", null)]);
		const refused = await saveMatchupResearch(db, null, degraded, "pregame", { promote: true });
		expect(refused.promoted).toBe(false);
		expect(refused.reason).toStartWith("Keeping stored research for 1900-01-01 (pregame)");
		expect(refused.id).not.toBe(first.id);

		const older = feed(RESEARCH_DAY, "1900-01-01T09:00:00+00:00", [game("1", "https://logo/MTL.svg")]);
		expect((await saveMatchupResearch(db, null, older, "pregame", { promote: true })).promoted).toBe(false);
		expect((await getCurrentResearch(db, RESEARCH_DAY, "pregame"))?.generated_at_utc).toBe(full.generated_at_utc);

		const richer = feed(RESEARCH_DAY, "1900-01-01T12:00:00+00:00", [
			game("1", "https://logo/MTL.svg"),
			game("2", null),
		]);
		expect((await saveMatchupResearch(db, null, richer, "pregame", { promote: true })).promoted).toBe(true);
		expect((await getCurrentResearch(db, RESEARCH_DAY, "pregame"))?.games).toHaveLength(2);
		await expect(saveMatchupResearch(db, null, full, "full_slate", { promote: true })).rejects.toThrow(
			"Only pregame matchup research",
		);
	});

	test("hobby briefings are always stored but only served when coverage does not shrink", async () => {
		const full = await saveHobbyBriefing(
			db,
			null,
			hobby(RESEARCH_DAY, "1900-01-01T11:47:00+00:00", [game("1", "https://logo/MTL.svg")]),
		);
		expect(full.promoted).toBe(true);
		const degraded = await saveHobbyBriefing(
			db,
			null,
			hobby(RESEARCH_DAY, "1900-01-01T15:47:00+00:00", [game("1", null)]),
		);
		expect(degraded).toMatchObject({ promoted: false });
		expect(degraded.reason).toStartWith("Keeping stored research");
		const stored = await db
			.select({ id: hobbyBriefings.id })
			.from(hobbyBriefings)
			.where(eq(hobbyBriefings.slateDay, RESEARCH_DAY));
		expect(stored).toHaveLength(2);
		const served = await getCurrentResearch(db, RESEARCH_DAY, "hobby");
		expect(served?.generated_at_utc).toBe("1900-01-01T11:47:00+00:00");
		expect(await getCurrentResearch(db, "1900-01-02", "hobby")).toBeNull();
	});

	test("importing the legacy data directory twice creates nothing the second time", async () => {
		const dir = await mkdtemp(join(tmpdir(), "mainer-import-"));
		try {
			await cp(resolve(import.meta.dir, "../../..", DEFAULT_DATA_DIR), dir, { recursive: true });
			const counts = async () => {
				const [row] = await client`SELECT
					(SELECT count(*) FROM collector_snapshots)::int AS snapshots,
					(SELECT count(*) FROM audit_reports)::int AS audits,
					(SELECT count(*) FROM matchup_research)::int AS research,
					(SELECT count(*) FROM research_current)::int AS current,
					(SELECT count(*) FROM pregame_archive)::int AS archives,
					(SELECT count(*) FROM pregame_candidates)::int AS candidates,
					(SELECT count(*) FROM settlements)::int AS settlements,
					(SELECT count(*) FROM verified_final_games)::int AS finals,
					(SELECT count(*) FROM backtest_reports)::int AS backtests,
					(SELECT count(*) FROM coaching_reviews)::int AS coaching`;
				return row;
			};
			const firstRun = await startRun(db, { kind: "import", offline: true, args: { test: true } });
			const first = await importLegacy(db, firstRun, dir);
			await finishRun(db, firstRun, { status: "succeeded", summary: first });
			const afterFirst = await counts();
			const secondRun = await startRun(db, { kind: "import", offline: true, args: { test: true } });
			const second = await importLegacy(db, secondRun, dir);
			await finishRun(db, secondRun, { status: "succeeded", summary: second });
			expect(await counts()).toEqual(afterFirst);
			expect(second.archives.created).toEqual([]);
			expect(second.archives.existing.length).toBe(first.archives.created.length + first.archives.existing.length);
			expect(second.snapshot?.id).toBe(first.snapshot?.id);
			expect(second.matchups?.id).toBe(first.matchups?.id);
			expect(second.backtest).toMatchObject({ id: first.backtest?.id, created: false, verified_final_games_new: 0 });
		} finally {
			await rm(dir, { recursive: true, force: true });
		}
	});
});
