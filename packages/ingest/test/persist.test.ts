import { describe, expect, test } from "bun:test";
import type { LineupProfiles, SkaterGame } from "@mainer/core/schemas/derived";
import { createDb } from "@mainer/db/client";
import {
	goalieGameLogs,
	lineupObservations,
	playerBoxscoreUsage,
	playerIdentity,
	skaterGameLogs,
	teamBoxscoreGames,
} from "@mainer/db/schema";
import { eq, inArray } from "drizzle-orm";
import {
	boxscoreRows,
	gameRows,
	goalieLogRows,
	lineupRows,
	refreshPlayerIdentity,
	rosterRows,
	situationalRows,
	skaterLogRows,
	teamGameRows,
	upsertRows,
} from "../src/persist.ts";

const encoder = new TextEncoder();

function side(prefix: number, shotsPerSkater: number[]) {
	const skater = (i: number) => ({
		playerId: prefix + i,
		sweaterNumber: i + 1,
		name: { default: `P. Player${prefix + i}` },
		position: i < 12 ? "C" : "D",
		toi: "15:30",
		shifts: 20,
		sog: shotsPerSkater[i],
		goals: 0,
		blockedShots: 1,
	});
	const all = shotsPerSkater.map((_, i) => skater(i));
	return { forwards: all.slice(0, 12), defense: all.slice(12), goalies: [] };
}

function boxscore(overrides: Record<string, unknown> = {}) {
	const awayShots = Array.from({ length: 18 }, (_, i) => (i < 10 ? 2 : 1)); // 28
	const homeShots = Array.from({ length: 18 }, () => 1); // 18
	return {
		id: 2026020500,
		gameType: 2,
		gameState: "OFF",
		gameDate: "2026-12-10",
		awayTeam: { abbrev: "TB", sog: 28 },
		homeTeam: { abbrev: "BOS", sog: 18 },
		playerByGameStats: { awayTeam: side(8470000, awayShots), homeTeam: side(8480000, homeShots) },
		...overrides,
	};
}

describe("BoxscoreRows", () => {
	test("final reconciled boxscore yields team totals and per-skater usage", () => {
		const mapped = boxscoreRows(boxscore(), 77);
		expect(mapped).not.toBeNull();
		const { game, usage } = mapped as NonNullable<typeof mapped>;
		expect(game).toMatchObject({
			gameId: 2026020500,
			gameDate: "2026-12-10",
			gameType: 2,
			state: "OFF",
			awayTeam: "TBL",
			homeTeam: "BOS",
			awaySog: 28,
			homeSog: 18,
			reconciled: true,
			sourceFetchId: 77,
		});
		expect(game.totals).toMatchObject({ away: { team: "TBL", shots: 28 }, home: { team: "BOS", shots: 18 } });
		expect(usage.length).toBe(36);
		expect(usage[0]).toEqual({
			gameId: 2026020500,
			nhlPlayerId: 8470000,
			team: "TBL",
			name: "P. Player8470000",
			position: "F",
			sweaterNumber: 1,
			toiMinutes: 15.5,
			shifts: 20,
			shots: 2,
			blocks: 1,
			goals: 0,
			sourceFetchId: 77,
		});
		expect(usage.filter((u) => u.position === "D").length).toBe(12);
	});

	test("skater SOG that disagrees with official team SOG is stored unreconciled", () => {
		const mapped = boxscoreRows(boxscore({ homeTeam: { abbrev: "BOS", sog: 19 } }), null);
		expect(mapped?.game.reconciled).toBe(false);
		expect(mapped?.game.totals).toBeNull();
		expect(mapped?.game.homeSog).toBe(19);
	});

	test("goalies who played get usage without invented skater stats; unused backups get none", () => {
		const payload = boxscore();
		const goalie = { sweaterNumber: 35, position: "G", goalsAgainst: 2, saves: 34 };
		Object.assign(payload.playerByGameStats.homeTeam, {
			goalies: [
				{ ...goalie, playerId: 8477465, name: { default: "T. Jarry" }, toi: "59:30" },
				{ ...goalie, playerId: 8482221, name: { default: "D. Levi" }, toi: "00:00" },
			],
		});
		const goalies = (boxscoreRows(payload, null)?.usage ?? []).filter((u) => u.position === "G");
		expect(goalies).toEqual([
			{
				gameId: 2026020500,
				nhlPlayerId: 8477465,
				team: "BOS",
				name: "T. Jarry",
				position: "G",
				sweaterNumber: 35,
				toiMinutes: 59.5,
				shifts: null,
				shots: null,
				blocks: null,
				goals: null,
				sourceFetchId: null,
			},
		]);
	});

	test("in-progress games keep the team row but no partial usage", () => {
		const mapped = boxscoreRows(boxscore({ gameState: "LIVE" }), null);
		expect(mapped?.game.state).toBe("LIVE");
		expect(mapped?.game.reconciled).toBe(false);
		expect(mapped?.usage).toEqual([]);
	});

	test("missing values stay null rather than zero", () => {
		const payload = boxscore();
		const first = payload.playerByGameStats.awayTeam.forwards[0] as Record<string, unknown>;
		delete first.sog;
		first.toi = "bad";
		const usage = boxscoreRows(payload, null)?.usage ?? [];
		expect(usage[0]).toMatchObject({ shots: null, toiMinutes: null });
	});

	test("unparseable payloads are skipped", () => {
		expect(boxscoreRows({ nope: true }, null)).toBeNull();
		expect(boxscoreRows(boxscore({ gameState: undefined }), null)).toBeNull();
	});
});

describe("SituationalRows", () => {
	const url = "https://moneypuck.com/moneypuck/playerData/teamPlayerGameByGame/2026/regular/skaters/BOS.csv";
	const csv = [
		"playerId,gameId,situation,icetime,playerTeam",
		"8478000,2026020500,5on5,900,BOS",
		"8478000,2026020500,5on4,120,BOS",
		"8478000,2026020500,all,1100,BOS",
		"8478000,2026020500,4on5,60,BOS",
		"8479000,2026020500,5on5,800,TBL",
		"abc,2026020500,5on5,800,BOS",
		"8478001,2026020500,5on5,5000,BOS",
		"8478002,2026020500,5on5,,BOS",
		"8478003,bad-id,5on5,700,BOS",
	].join("\n");

	test("keeps only 5on5/5on4 rows for the file's team with valid seconds", () => {
		expect(situationalRows(url, encoder.encode(csv), 5)).toEqual([
			{ gameId: 2026020500, nhlPlayerId: 8478000, team: "BOS", situation: "5on5", seconds: 900, sourceFetchId: 5 },
			{ gameId: 2026020500, nhlPlayerId: 8478000, team: "BOS", situation: "5on4", seconds: 120, sourceFetchId: 5 },
		]);
	});

	test("unreadable tables and unrecognised URLs yield nothing", () => {
		expect(situationalRows(url, encoder.encode(""), null)).toEqual([]);
		expect(situationalRows("https://example.com/x.csv", encoder.encode(csv), null)).toEqual([]);
	});
});

describe("LineupRows", () => {
	const profiles: LineupProfiles = {
		as_of: "2026-12-13",
		teams: {
			BOS: {
				forwards: [["A", "B", "C"], [], ["D", "E", "F"], ["G", "H", "I"]],
				defense: [["J", "K"], ["L", "M"], []],
				goalies: ["Goalie"],
				special_teams: [["A", "B", "C", "J", "D"], [], ["E", "F", "K", "L"], []],
				special_teams_evidence: {
					scope: "observed_previous_game",
					observed_date: "2026-12-11",
					source_url: "https://daily.hockey/teams/boston-bruins/lines",
				},
				lineup_evidence: {
					scope: "observed_previous_game",
					observed_date: "2026-12-11",
					source_url: "https://daily.hockey/games/1/tbl-at-bos-2026-12-13",
				},
			},
		},
	};

	test("maps one row per observed unit and skips empty units", () => {
		const rows = lineupRows("2026-12-13", profiles, "2026-12-13T22:39:48.000Z");
		expect(rows.map((r) => r.unit)).toEqual(["L1", "L3", "L4", "D1", "D2", "PP1", "PK1"]);
		expect(rows[0]).toEqual({
			slateDay: "2026-12-13",
			team: "BOS",
			unit: "L1",
			players: ["A", "B", "C"],
			observedDate: "2026-12-11",
			scope: "observed_previous_game",
			sourceUrl: "https://daily.hockey/games/1/tbl-at-bos-2026-12-13",
			recordedAt: "2026-12-13T22:39:48.000Z",
		});
		expect(rows.find((r) => r.unit === "PK1")).toMatchObject({
			players: ["E", "F", "K", "L"],
			sourceUrl: "https://daily.hockey/teams/boston-bruins/lines",
		});
	});

	test("special-teams units fall back to the lineup evidence", () => {
		const { special_teams_evidence: _, ...team } = profiles.teams.BOS;
		const rows = lineupRows("2026-12-13", { ...profiles, teams: { BOS: team } }, "t");
		expect(rows.find((r) => r.unit === "PP1")?.sourceUrl).toBe("https://daily.hockey/games/1/tbl-at-bos-2026-12-13");
	});

	test("units without dated evidence are never stored", () => {
		const team = {
			...profiles.teams.BOS,
			special_teams_evidence: undefined,
			lineup_evidence: { observed_date: "", source_url: "" },
		};
		expect(lineupRows("2026-12-13", { ...profiles, teams: { BOS: team } }, "t")).toEqual([]);
	});
});

describe("GameRows", () => {
	test("official regular-season games for the Eastern day with venue", () => {
		const scoreboard = {
			games: [
				{
					id: 2026020527,
					gameType: 2,
					gameState: "FUT",
					startTimeUTC: "2026-12-14T00:00:00Z",
					awayTeam: { abbrev: "TB" },
					homeTeam: { abbrev: "BOS" },
					venue: { default: "TD Garden" },
				},
				{
					id: 2026010001,
					gameType: 1,
					gameState: "FUT",
					startTimeUTC: "2026-12-14T00:00:00Z",
					awayTeam: { abbrev: "NYR" },
					homeTeam: { abbrev: "NJD" },
				},
			],
		};
		expect(gameRows(scoreboard, "2026-12-13", "2026-12-13T22:39:48.000Z", 9)).toEqual([
			{
				id: 2026020527,
				slateDay: "2026-12-13",
				startUtc: "2026-12-14T00:00:00+00:00",
				awayTeam: "TBL",
				homeTeam: "BOS",
				state: "FUT",
				venue: "TD Garden",
				lastSeenAt: "2026-12-13T22:39:48.000Z",
				sourceFetchId: 9,
			},
		]);
	});
});

describe("LogRows", () => {
	const skater: SkaterGame = {
		date: "2026-12-12",
		player: "Zach Werenski",
		source_player_id: "5294",
		team: "CBJ",
		opponent: "MTL",
		position: "D",
		goals: 0,
		assists: 1,
		points: 1,
		shots: 3,
		blocks: 2,
	};

	test("skater logs carry season, release date and provenance id", () => {
		expect(skaterLogRows([skater], "2026-27", "2026-12-13", 3)).toEqual([
			{
				sourcePlayerId: "5294",
				gameDate: "2026-12-12",
				team: "CBJ",
				opponent: "MTL",
				season: "2026-27",
				player: "Zach Werenski",
				position: "D",
				goals: 0,
				assists: 1,
				points: 1,
				shots: 3,
				blocks: 2,
				sourceFetchId: 3,
				releaseDate: "2026-12-13",
			},
		]);
	});

	test("goalie rows keep the raw row and skip unkeyable rows", () => {
		const row = { Date: "2026-12-12", Player: "Ville Husso", ID: "5685", Team: "ANH", Opp: "BUF", Season: "2026-27" };
		const rows = goalieLogRows([row, { Date: "2026-12-12", Team: "BOS" }, { ...row, Date: "12/12/2026" }], null, null);
		expect(rows).toEqual([
			{
				sourcePlayerId: "5685",
				gameDate: "2026-12-12",
				team: "ANA",
				opponent: "BUF",
				season: "2026-27",
				player: "Ville Husso",
				row,
				sourceFetchId: null,
				releaseDate: null,
			},
		]);
	});

	test("team 5v5 metric columns come from the raw MoneyPuck row; blanks stay null", () => {
		const rows = teamGameRows(
			{
				BOS: [
					{
						date: "2026-12-10",
						game_id: "2026020500",
						seconds: 3000,
						raw: { season: "2026", xGoalsFor: "2.5", xGoalsAgainst: "", shotAttemptsFor: "55" },
					},
				],
			},
			(team) => (team === "BOS" ? 11 : null),
		);
		expect(rows[0]).toMatchObject({
			team: "BOS",
			gameId: 2026020500,
			gameDate: "2026-12-10",
			season: "2026",
			iceTimeSeconds: 3000,
			xGoalsFor: 2.5,
			xGoalsAgainst: null,
			shotAttemptsFor: 55,
			highDangerShotsFor: null,
			sourceFetchId: 11,
		});
	});

	test("roster rows lift reconciliation facts out of the payload", () => {
		const rows = rosterRows(
			"2026-12-13",
			{ BOS: { last_game_id: 2026020500, last_game_date: "2026-12-11" }, TBL: { fetch_error: "SourceFetchError: x" } },
			"t",
		);
		expect(rows.map((r) => [r.team, r.lastGameId, r.lastGameDate, r.fetchError])).toEqual([
			["BOS", 2026020500, "2026-12-11", null],
			["TBL", null, null, "SourceFetchError: x"],
		]);
	});
});

const DB_URL = process.env.MAINER_DB_TEST_URL;

describe.skipIf(!DB_URL)("RefreshPlayerIdentity (database)", () => {
	test("maps skaters and goalies, and drops a mapping that a later game contradicts", async () => {
		const { db, sql } = createDb(DB_URL, 1);
		const games = [1997020001, 1997020002];
		const ids = ["test-skater", "test-goalie", "test-unmatched"];
		const clean = async () => {
			await db.delete(playerIdentity).where(inArray(playerIdentity.sourcePlayerId, ids));
			await db.delete(skaterGameLogs).where(inArray(skaterGameLogs.sourcePlayerId, ids));
			await db.delete(goalieGameLogs).where(inArray(goalieGameLogs.sourcePlayerId, ids));
			await db.delete(playerBoxscoreUsage).where(inArray(playerBoxscoreUsage.gameId, games));
			await db.delete(teamBoxscoreGames).where(inArray(teamBoxscoreGames.gameId, games));
		};
		const play = async (gameId: number, gameDate: string, skaterNhlId: number) => {
			await db
				.insert(teamBoxscoreGames)
				.values({ gameId, gameDate, state: "OFF", awayTeam: "MTL", homeTeam: "BOS", reconciled: false });
			const usage = { gameId, team: "MTL" };
			await db.insert(playerBoxscoreUsage).values([
				{ ...usage, nhlPlayerId: skaterNhlId, name: "Q. Testskater", position: "F" },
				{ ...usage, nhlPlayerId: 902, name: "Q. Testgoalie", position: "G" },
			]);
			const log = { gameDate, team: "MTL", opponent: "BOS", season: "1996-97" };
			const stats = { goals: 0, assists: 0, points: 0, shots: 0, blocks: 0 };
			await db.insert(skaterGameLogs).values([
				{ ...log, ...stats, sourcePlayerId: ids[0], player: "Quinn Testskater", position: "C" },
				{ ...log, ...stats, sourcePlayerId: ids[2], player: "Quinn Testabsent", position: "C" },
			]);
			await db.insert(goalieGameLogs).values({ ...log, sourcePlayerId: ids[1], player: "Quinn Testgoalie", row: {} });
		};
		const stored = async () =>
			(await db.select().from(playerIdentity).where(inArray(playerIdentity.sourcePlayerId, ids)))
				.map((row) => [row.sourcePlayerId, row.nhlPlayerId, row.matchedGames])
				.sort();
		try {
			await clean();
			await play(games[0], "1997-01-01", 901);
			const lines: string[] = [];
			const first = await refreshPlayerIdentity(db, (line) => lines.push(line));
			expect(await stored()).toEqual([
				["test-goalie", 902, 1],
				["test-skater", 901, 1],
			]);
			expect(lines.join()).toContain("Quinn Testabsent (test-unmatched)");
			await play(games[1], "1997-01-02", 903);
			const second = await refreshPlayerIdentity(db, () => {});
			expect(await stored()).toEqual([["test-goalie", 902, 2]]);
			expect(second).toEqual({ ...first, mapped: first.mapped - 1, unmatched: first.unmatched + 1 });
		} finally {
			await clean();
			await sql.end();
		}
	});
});

describe.skipIf(!DB_URL)("UpsertRows (database)", () => {
	test("re-running a lineup upsert is idempotent and keeps the newest observation", async () => {
		const { db, sql } = createDb(DB_URL, 1);
		const day = "1999-01-02";
		const row = {
			slateDay: day,
			team: "BOS",
			unit: "L1",
			players: ["A", "B", "C"],
			observedDate: "1999-01-01",
			scope: "observed_previous_game",
			sourceUrl: "https://daily.hockey/x",
			recordedAt: "1999-01-02T00:00:00Z",
		};
		const target = [lineupObservations.slateDay, lineupObservations.team, lineupObservations.unit];
		try {
			await upsertRows(db, lineupObservations, [row, { ...row, unit: "L2" }], target);
			await upsertRows(db, lineupObservations, [{ ...row, players: ["A", "B", "D"] }, row], target);
			await upsertRows(db, lineupObservations, [{ ...row, players: ["A", "B", "D"] }], target);
			const stored = await db.select().from(lineupObservations).where(eq(lineupObservations.slateDay, day));
			expect(stored.length).toBe(2);
			expect(stored.find((r) => r.unit === "L1")?.players).toEqual(["A", "B", "D"]);
		} finally {
			await db.delete(lineupObservations).where(eq(lineupObservations.slateDay, day));
			await sql.end();
		}
	});
});
