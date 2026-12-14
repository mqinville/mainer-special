import { describe, expect, test } from "bun:test";
import { ValueError } from "../src/errors.ts";
import { buildHobbyBriefing, HOBBY_SCHEMA, type HobbyBriefingOptions } from "../src/hobby-briefing.ts";

const DAY = "2026-11-17";
const STAMP = "2026-11-17T16:00:00+00:00";
const START = "2026-11-17T23:00:00Z";
const NOW = new Date(STAMP);

type Json = Record<string, unknown>;

function source(games?: Json[]) {
	return {
		games: games ?? [
			{
				id: 2026020301,
				gameType: 2,
				startTimeUTC: START,
				gameState: "FUT",
				awayTeam: { abbrev: "ANA" },
				homeTeam: { abbrev: "BOS" },
			},
		],
	};
}

const build = (scoreboard: unknown, extra: Partial<HobbyBriefingOptions> = {}) =>
	buildHobbyBriefing(DAY, scoreboard, { generatedAt: STAMP, now: NOW, ...extra });

describe("HobbyBriefing", () => {
	// The Python case also asserts render(...) HTML markers; the web slice ports those.
	test("partial slate is usable without verified players or units", () => {
		const data = build(source());
		expect(data.schema_version).toBe(HOBBY_SCHEMA);
		expect(data.quality.schedule).toBe("official_nhl");
		expect(data.quality.research_matchups_used).toBe(0);
		const brief = data.briefing;
		expect(brief.hobby_release).toBe(true);
		expect(brief.publication_ready).toBe(false);
		expect(brief.games_upcoming).toBe(1);
		expect(brief.games[0].player_opportunities).toEqual({ ANA: [], BOS: [] });
	});

	test("research only used when date and matchup identical", () => {
		const research = {
			schema_version: "mainer-matchups-v1",
			slate_date_eastern: DAY,
			data_snapshot_as_of: DAY,
			slate_shortlist: [],
			games: [
				{
					game: { id: 2026020301, away: "ANA", home: "BOS", start_utc: START },
					data_status: "ready",
					player_opportunities: { ANA: [{ player: "Example" }], BOS: [] },
					away_team: { l10: { cf60: 50 } },
				},
			],
		};
		// The official games parser emits an ISO offset timestamp; match exactly.
		const generated = build(source());
		research.games[0].game.start_utc = generated.briefing.games[0].game.start_utc;
		const result = build(source(), { research });
		expect(result.quality.research_matchups_used).toBe(1);
		expect(((result.briefing.games[0].away_team as Json).l10 as Json).cf60).toBe(50);
		const wrong = { ...research, slate_date_eastern: "2026-11-16" };
		expect(build(source(), { research: wrong }).quality.research_matchups_used).toBe(0);
		const wrong2 = {
			...research,
			games: [{ ...research.games[0], game: { ...research.games[0].game, away: "NYR" } }],
		};
		expect(build(source(), { research: wrong2 }).quality.research_matchups_used).toBe(0);
	});

	// The Python case also asserts the rendered HTML contains renderLineups; the web slice ports that.
	test("partial observed lineups restore to hobby dashboard", () => {
		const observed = {
			as_of: DAY,
			published_date: DAY,
			status: "observed_previous_game",
			teams: {
				ANA: {
					forwards: [["A", "B", "C"]],
					defense: [["D", "E"]],
					goalies: ["F"],
					special_teams: [["A", "B", "C", "D", "E"]],
					lineup_evidence: { observed_date: "2026-11-16", source_url: "https://daily.hockey/games/example" },
					special_teams_evidence: {
						scope: "observed_previous_game",
						observed_date: "2026-11-16",
						source_url: "https://daily.hockey/games/example",
					},
				},
				NYR: { lineup_evidence: { observed_date: "2026-11-16", source_url: "https://daily.hockey/games/other" } },
			},
			source: { publisher: "daily.hockey", url: "https://daily.hockey/games/example" },
		};
		const release = build(source(), { lineups: observed });
		const profiles = release.briefing.lineup_profiles;
		expect(Object.keys(profiles?.teams ?? {}).sort()).toEqual(["ANA"]);
		expect((profiles?.teams.ANA.forwards?.[0] ?? []).join("")).toContain("A");
		expect(release.briefing.hobby_release).toBe(true);
	});

	test("reject stale or undated lineups without blocking briefing", () => {
		const observed = {
			as_of: DAY,
			teams: {
				ANA: { forwards: [["A"]], lineup_evidence: { observed_date: DAY, source_url: "https://daily.hockey/" } },
			},
		};
		const brief = build(source(), { lineups: observed }).briefing;
		expect(brief).not.toHaveProperty("lineup_profiles");
		expect(brief.games_upcoming).toBe(1);
	});

	test("no game day is valid", () => {
		const result = build(source([]));
		expect(result.briefing.games_upcoming).toBe(0);
		expect(result.briefing.games).toEqual([]);
	});

	test("duplicate team malformed scoreboard fails", () => {
		const games = source().games;
		expect(() => build({ games: [...games, ...games] })).toThrow(ValueError);
	});

	// Data part of test_hobby_shell_keeps_strict_verified_source_path_distinct: the hobby envelope
	// carries the hobby schema, never the strict verified one. The live_feed_url/HOBBY_MODE render
	// assertions belong to the web slice (render) and the dead Sites delivery path.
	test("hobby shell keeps strict verified source path distinct", () => {
		const data = build(source());
		expect(data.schema_version).toBe("mainer-hobby-briefing-v1");
		expect(data.briefing.hobby_release).toBe(true);
		expect(JSON.stringify(data)).not.toContain("mainer-verified-briefing-v1");
	});
});
