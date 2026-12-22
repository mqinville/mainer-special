import { describe, expect, test } from "bun:test";
import type { PregameCandidate } from "@mainer/core/schemas/derived";
import {
	archiveRows,
	type CandidateKey,
	coachingRows,
	matchSettlementOrdinals,
	nondegradingRefusal,
	researchRow,
	snapshotRow,
} from "../src/repo.ts";
import { archive, candidate, feed, game, settled, snapshot } from "./fixtures.ts";

const DAY = "1999-01-01";

function keys(day: string, archived: PregameCandidate[]): CandidateKey[] {
	return archiveRows(archive(day, archived)).candidates.map((row) => ({
		slateDay: row.slateDay,
		ordinal: row.ordinal,
		gameId: row.gameId,
		team: row.team,
		sourcePlayerId: row.sourcePlayerId,
		market: row.market,
	}));
}

describe("Settlement ordinal matching", () => {
	test("settled entries pair with the frozen candidate index by day, game, team, source id and market", () => {
		const a = candidate({ source_player_id: "1", market: "sog2" });
		const b = candidate({ source_player_id: "2", market: "points1" });
		const c = candidate({ source_player_id: "1", market: "blocks2" });
		const { matched, unmatched } = matchSettlementOrdinals(keys(DAY, [a, b, c]), [
			settled(DAY, c),
			settled(DAY, a, { status: "miss", hit: false, actual: 1 }),
		]);
		expect(unmatched).toEqual([]);
		expect(matched.map((m) => [m.slateDay, m.ordinal, m.entry.status])).toEqual([
			[DAY, 2, "hit"],
			[DAY, 0, "miss"],
		]);
	});

	test("entries without a frozen candidate (other day, team or player) stay unmatched", () => {
		const a = candidate();
		const { matched, unmatched } = matchSettlementOrdinals(keys(DAY, [a]), [
			settled("1999-01-02", a),
			settled(DAY, { ...a, team: "TOR" }),
			settled(DAY, { ...a, source_player_id: "other" }),
		]);
		expect(matched).toEqual([]);
		expect(unmatched).toHaveLength(3);
	});

	test("repeated identical keys pair in ordinal order and never reuse an ordinal", () => {
		const a = candidate();
		const { matched, unmatched } = matchSettlementOrdinals(keys(DAY, [a, a]), [
			settled(DAY, a),
			settled(DAY, a),
			settled(DAY, a),
		]);
		expect(matched.map((m) => m.ordinal)).toEqual([0, 1]);
		expect(unmatched).toHaveLength(1);
	});
});

describe("Pregame archive rows", () => {
	test("candidate ordinal is the index in the archive and fields map one to one", () => {
		const rows = archiveRows(archive(DAY, [candidate(), candidate({ team: "TOR", l5_hits: null, l5_games: null })]));
		expect(rows.archive).toMatchObject({ slateDay: DAY, schemaVersion: "mainer-pregame-v1", dataSnapshotAsOf: DAY });
		expect(rows.candidates.map((row) => row.ordinal)).toEqual([0, 1]);
		expect(rows.candidates[1]).toMatchObject({
			slateDay: DAY,
			gameId: 1999020001,
			team: "TOR",
			awayTeam: "MTL",
			homeTeam: "TOR",
			l5Hits: null,
			l5Games: null,
			opponentPercentile: 61.5,
		});
	});

	test("a candidate whose game id is not a number is refused", () => {
		for (const game_id of ["", "abc", "1999020001x", "1e3", "99999999999999999999"]) {
			expect(() => archiveRows(archive(DAY, [candidate({ game_id })]))).toThrow("Invalid NHL game id");
		}
	});

	test("an archive with another schema version is refused", () => {
		const bad = { ...archive(DAY, []), schema_version: "mainer-pregame-v0" };
		expect(() => archiveRows(bad as never)).toThrow("Invalid pregame archive");
	});
});

describe("Coaching library rows", () => {
	const record = {
		name: "Coach",
		style: "Style",
		commentary: "Commentary",
		implication: "Implication",
		source_title: "Title",
		url: "https://example.test/coach",
	};

	test("team reviewed_on takes precedence; otherwise the library date applies", () => {
		const { rows, skipped } = coachingRows({
			reviewed_on: "2026-11-16",
			source_policy: "policy",
			teams: { MTL: record, BOS: { ...record, reviewed_on: "2026-11-17", source_published_on: "2026-11-10" } },
		});
		expect(skipped).toEqual([]);
		expect(rows.map((row) => [row.team, row.reviewedOn, row.sourcePublishedOn, row.sourcePolicy])).toEqual([
			["MTL", "2026-11-16", null, "policy"],
			["BOS", "2026-11-17", "2026-11-10", "policy"],
		]);
		expect(rows[0]).toMatchObject({ name: "Coach", sourceTitle: "Title", url: "https://example.test/coach" });
		expect(rows[1].record).toMatchObject({ reviewed_on: "2026-11-17" });
	});

	test("records missing mandatory fields or a usable review date are skipped and reported", () => {
		const { rows, skipped } = coachingRows({
			reviewed_on: "2026-11-16",
			teams: {
				MTL: { ...record, style: "  " },
				NYR: { ...record, url: undefined },
				VAN: { ...record, reviewed_on: null },
				UTA: { ...record, reviewed_on: "2026-02-30" },
				TOR: record,
			},
		});
		expect(rows.map((row) => row.team)).toEqual(["TOR"]);
		expect(skipped).toEqual([
			{ team: "MTL", reason: "missing mandatory field(s): style" },
			{ team: "NYR", reason: "missing mandatory field(s): url" },
			{ team: "VAN", reason: "invalid reviewed_on: null" },
			{ team: "UTA", reason: 'invalid reviewed_on: "2026-02-30"' },
		]);
	});
});

describe("Document rows", () => {
	test("collector snapshot row keys on as_of and the audit generation instant", () => {
		const row = snapshotRow(snapshot(DAY, "1999-01-01T05:00:00.123456+00:00"), {
			publishable: false,
			moneyTeamsOk: 1,
			playerCount: 0,
		});
		expect(row).toMatchObject({
			asOf: DAY,
			season: "2026",
			generatedAt: "1999-01-01T05:00:00.123456+00:00",
			schemaVersion: "mainer-collector-v1",
			publishable: false,
			moneyTeamsOk: 1,
			playerCount: 0,
		});
	});

	test("matchup research row counts games and ready games and derives coverage keys", () => {
		const ready = { ...game("2", "https://logo/MTL.svg"), data_status: "ready" as const };
		const row = researchRow(feed(DAY, "1999-01-01T05:00:00+00:00", [game("1", null), ready]), "pregame");
		expect(row).toMatchObject({ slateDay: DAY, mode: "pregame", snapshotAsOf: DAY, gameCount: 2, readyGames: 1 });
		expect(row.coverageKeys).toContain(JSON.stringify(["1", "MTL", "TOR", "schedule"]));
		expect(row.coverageKeys).toEqual([...new Set(row.coverageKeys)].sort());
	});
});

describe("Non-degrading refusal detection", () => {
	test("only the trigger's check violation is a refusal, also when wrapped by the query layer", () => {
		const pg = Object.assign(new Error("Keeping stored research for 1999-01-01 (hobby): candidate lost 1"), {
			code: "23514",
		});
		expect(nondegradingRefusal(pg)).toStartWith("Keeping stored research");
		expect(nondegradingRefusal(new Error("Failed query", { cause: pg }))).toStartWith("Keeping stored research");
		expect(nondegradingRefusal(Object.assign(new Error("other check"), { code: "23514" }))).toBeNull();
		expect(nondegradingRefusal(Object.assign(new Error("Keeping stored research"), { code: "23505" }))).toBeNull();
		expect(nondegradingRefusal(new Error("network"))).toBeNull();
	});
});
