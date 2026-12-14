import { describe, expect, test } from "bun:test";
import { parseSkaters, parseTeamGames } from "../src/collect.ts";
import { ValueError } from "../src/errors.ts";
import { buildHobbyBriefing } from "../src/hobby-briefing.ts";
import { requireNondegrading } from "../src/hobby-coverage.ts";
import { buildMatchupFeed, type MatchupSnapshot, parseGames } from "../src/matchups.ts";
import { collectLineups, extractSide } from "../src/observed-lineups.ts";
import type { MatchupFeed } from "../src/schemas/derived.ts";
import { priorDay } from "../src/time.ts";
import { coachingForSlate } from "../src/verified-coaches.ts";

const DAY = "2026-11-17";
const SCOREBOARD = {
	games: [
		{
			id: 2026020001,
			gameType: 2,
			awayTeam: { abbrev: "LAK" },
			homeTeam: { abbrev: "BOS" },
			gameState: "LIVE",
			startTimeUTC: "2026-11-18T00:00:00Z",
		},
		{
			id: 2026020002,
			gameType: 2,
			awayTeam: { abbrev: "MTL" },
			homeTeam: { abbrev: "TOR" },
			gameState: "PRE",
			startTimeUTC: "2026-11-18T03:00:00Z",
		},
	],
};
const NOW = new Date("2026-11-18T01:00:00Z");
const NOW_ISO = "2026-11-18T01:00:00+00:00";

type Json = Record<string, unknown>;

describe("FullHobbySlate", () => {
	test("late refresh keeps full slate but default remains pregame", () => {
		expect(parseGames(SCOREBOARD, DAY, NOW)).toHaveLength(1);
		expect(parseGames(SCOREBOARD, DAY, NOW, { fullSlate: true })).toHaveLength(2);
		const later = new Date("2026-11-18T04:00:00Z");
		expect(parseGames(SCOREBOARD, DAY, later)).toEqual([]);
		expect(parseGames(SCOREBOARD, DAY, later, { fullSlate: true })).toHaveLength(2);
	});

	test("same-day stat rows excluded", () => {
		const skater = {
			Player: "Example",
			ID: "1",
			Team: "LAK",
			Opp: "BOS",
			Season: "2026-27",
			Assists: "0",
			"Blocked Shots": "0",
			Goals: "0",
			Shots: "3",
		};
		const rows = [DAY, priorDay(DAY)].map((date) => ({ ...skater, Date: date }));
		expect(parseSkaters(rows, "2026-27", priorDay(DAY)).map((r) => r.date)).toEqual(["2026-11-16"]);
		const team: Record<string, string> = { situation: "5on5", iceTime: "2000", season: "2026" };
		for (const key of [
			"xGoalsFor",
			"xGoalsAgainst",
			"shotAttemptsFor",
			"shotAttemptsAgainst",
			"unblockedShotAttemptsFor",
			"unblockedShotAttemptsAgainst",
			"highDangerShotsFor",
			"highDangerShotsAgainst",
		]) {
			team[key] = "1";
		}
		const teamRows = [DAY, priorDay(DAY)].map((date, index) => ({
			...team,
			gameId: String(index),
			gameDate: date.replaceAll("-", ""),
		}));
		expect(parseTeamGames(teamRows, "LAK", "2026-27", priorDay(DAY)).map((r) => r.date)).toEqual(["2026-11-16"]);
	});

	test("assembly retains started research and drops started shortlist", () => {
		const snapshot = {
			schema_version: "mainer-collector-v1",
			as_of: priorDay(DAY),
			teams: {},
			players: [],
		} as unknown as MatchupSnapshot;
		expect(() => buildMatchupFeed({ ...snapshot, as_of: DAY }, SCOREBOARD, DAY, NOW, { fullSlate: true })).toThrow(
			/prior-day/,
		);
		const research = buildMatchupFeed(snapshot, SCOREBOARD, DAY, NOW, { fullSlate: true });
		for (const row of research.games as Json[]) {
			row.data_status = "ready";
			const team = (row.game as Json).away as string;
			(row.player_opportunities as Json)[team] = [
				{ player: `${team} skater`, market: "sog2", l10_games: 10, l10_hits: 7 },
			];
		}
		const result = buildHobbyBriefing(DAY, SCOREBOARD, {
			research,
			strictHistory: true,
			generatedAt: NOW_ISO,
			coachingLibrary: {},
			now: NOW,
		});
		expect(result.quality.ready_research_matchups).toBe(2);
		const slate = result.briefing;
		expect(slate.data_snapshot_as_of).toBe(DAY);
		expect(slate.historical_games_through).toBe(priorDay(DAY));
		expect((slate.games[0].player_opportunities as Json).LAK).toMatchObject([{ l10_hits: 7 }]);
		expect(slate.slate_shortlist.map((p) => [p.game_index, p.team])).toEqual([[1, "MTL"]]);
	});

	test("partial coaching keeps only dated matching teams", () => {
		const profile: Json = {
			name: "verified",
			style: "verified",
			commentary: "verified",
			implication: "verified",
			source_title: "verified",
			url: "https://www.nhl.com/news/example",
		};
		const library = {
			reviewed_on: "2026-11-16",
			teams: { LAK: profile, BOS: { ...profile, reviewed_on: "2026-11-01" }, CHI: profile },
		};
		const slate = buildHobbyBriefing(DAY, SCOREBOARD, {
			strictHistory: true,
			coachingLibrary: library,
			now: NOW,
		}).briefing;
		expect(Object.keys(slate.coaching_profiles?.teams ?? {})).toEqual(["LAK"]);
		expect(coachingForSlate(slate, library)).toBeNull();
	});

	test("missing special teams unit does not discard verified line", () => {
		const fragment = "L1 #1 #2 #3 06:00 together at 5-on-5";
		const issues: Record<string, string> = {};
		const result = extractSide(
			fragment,
			{ "1": "A", "2": "B", "3": "C" },
			new Map(),
			[],
			priorDay(DAY),
			"https://daily.hockey/example",
			{ unitIssues: issues },
		);
		expect(result.forwards?.[0]).toEqual(["A", "B", "C"]);
		expect(result.special_teams).toEqual([[], [], [], []]);
		expect(issues).toHaveProperty("PP1");
		expect(issues).toHaveProperty("PK2");
	});

	test("live page fallback requires the exact previous game", async () => {
		const slate = { slate_date_eastern: DAY, games: [{ game: { id: "2026020001", away: "LAK", home: "BOS" } }] };
		const prior = "2026-11-14";
		const roster = {
			last_game_id: "2026020000",
			last_game_date: prior,
			last_game_skaters: ["A One", "B Two", "C Three"].map((name, i) => ({
				name,
				sweaterNumber: i + 1,
				position: "F",
			})),
		};
		const html =
			`<p>From the<!-- --> <a href="/games/2026020000/cgy-at-lak-${prior}">` +
			"Sat, Nov 14<!-- --> game<!-- --> vs CGY</a>, grouped by time.</p>" +
			"<p>L1 #1 #2 #3 6:00 together at 5-on-5</p>";
		const rosters = { LAK: roster, BOS: { ...roster, last_game_id: "2026029999" } };
		const [data, audit] = await collectLineups(
			slate,
			rosters,
			async (url) => (url.endsWith("/lines") ? html : "<p>Live</p>"),
			{ allowPartialUnits: true },
		);
		expect(Object.keys(data.teams)).toEqual(["LAK"]);
		expect(audit.team_page_fallback_teams).toEqual(["LAK"]);
		expect(audit.missing_teams).toContain("BOS");
	});

	test("empty official slate is valid", () => {
		const result = buildHobbyBriefing(DAY, { games: [] }, { strictHistory: true, coachingLibrary: {}, now: NOW });
		expect(result.briefing.games).toEqual([]);
	});

	test("same-day evidence cannot be replaced by different or partial evidence", () => {
		const old = buildHobbyBriefing(DAY, SCOREBOARD, { now: NOW });
		const fresh = buildHobbyBriefing(DAY, SCOREBOARD, { now: NOW });
		const awayTeam = (feed: MatchupFeed, index: number) => feed.games[index].away_team as Json;
		awayTeam(old.briefing, 0).l10 = { cf60: 0 };
		awayTeam(fresh.briefing, 1).l10 = { cf60: 60 };
		expect(() => requireNondegrading(old, fresh)).toThrow(/lost same-day evidence/);
		expect(() => requireNondegrading(old, fresh)).toThrow(ValueError);
		awayTeam(fresh.briefing, 0).l10 = { cf60: 0 };
		requireNondegrading(old, fresh);
		requireNondegrading(old, { ...fresh, slate_date_eastern: "2026-11-18" });
	});

	test("eastern midnight and DST", () => {
		const fall = { games: [{ ...SCOREBOARD.games[0], startTimeUTC: "2026-11-02T04:30:00Z" }] };
		expect(parseGames(fall, "2026-11-01", NOW, { fullSlate: true })).toHaveLength(1);
		expect(parseGames(fall, "2026-11-02", NOW, { fullSlate: true })).toEqual([]);
		const spring = { games: [{ ...SCOREBOARD.games[0], startTimeUTC: "2026-03-09T04:30:00Z" }] };
		expect(parseGames(spring, "2026-03-09", NOW, { fullSlate: true })).toHaveLength(1);
	});
});
