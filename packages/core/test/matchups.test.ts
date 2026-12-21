import { describe, expect, test } from "bun:test";
import { ValueError } from "../src/errors.ts";
import {
	assessMatchup,
	buildMatchupFeed,
	choosePlayers,
	classifyForShots,
	classifyInterest,
	type MatchupSnapshot,
	parseGames,
	percentRank,
	type ScreenPlayer,
	screenPlayerEvidence,
} from "../src/matchups.ts";
import type { TeamWindow } from "../src/schemas/derived.ts";

const game = (state = "FUT", when = "2026-11-16T01:00:00Z", gid = 2026020327) => ({
	id: gid,
	gameType: 2,
	gameState: state,
	startTimeUTC: when,
	awayTeam: { abbrev: "EDM" },
	homeTeam: { abbrev: "PHI" },
	venue: { default: "Wells Fargo Center" },
});

// Partial windows, as in the Python fixture.
const window = (n: number) =>
	({
		games: n,
		xgf60: 3.2,
		xga60: 2.9,
		cf60: 67.0,
		ca60: 69.0,
		ff60: 50.0,
		fa60: 48.0,
		hdf60: 12.0,
		hda60: 11.0,
	}) as unknown as TeamWindow;

const snapshot = (): MatchupSnapshot & {
	teams: Record<string, { l5: TeamWindow; l10: TeamWindow; last_date: string }>;
} => ({
	schema_version: "mainer-collector-v1",
	as_of: "2026-11-15",
	teams: {
		EDM: { l5: window(5), l10: window(10), last_date: "2026-11-14" },
		PHI: { l5: window(5), l10: window(10), last_date: "2026-11-14" },
	},
	players: [
		{
			player: "Demo Player",
			source_player_id: "1",
			latest_team: "EDM",
			l5: { sog2: { hits: 4, games: 5 } },
			l10: { sog2: { hits: 7, games: 10 } },
		},
	],
});

const now = new Date(Date.UTC(2026, 10, 15, 18, 0));

describe("Matchups", () => {
	test("date uses eastern not utc", () => {
		const found = parseGames({ games: [game("FUT", "2026-11-16T01:00:00Z")] }, "2026-11-15", now);
		expect(found).toHaveLength(1);
		expect(found[0].start_eastern).toContain("2026-11-15");
	});

	test("live final and past excluded", () => {
		const schedule = { games: [game("LIVE"), game("FINAL"), game("FUT", "2026-11-15T17:00:00Z")] };
		expect(parseGames(schedule, "2026-11-15", now)).toEqual([]);
	});

	test("future games screened and zero otherwise", () => {
		const feed = buildMatchupFeed(snapshot(), { games: [game()] }, "2026-11-15", now);
		expect(feed.games_upcoming).toBe(1);
		const m = feed.games[0];
		expect(m.data_status).toBe("ready");
		const sog = m.player_opportunities.EDM.filter((x) => x.market === "sog2");
		expect(sog[0].l10_hits).toBe(7);
		expect(sog[0].opponent_5v5_column).toBe("ca60");
		expect(percentRank(69, [40, 69, 90])).toBe(66.7);
	});

	test("stale source suppresses opportunities", () => {
		const old = snapshot();
		old.teams.PHI.last_date = "2026-10-30";
		const feed = buildMatchupFeed(old, { games: [game()] }, "2026-11-15", now);
		expect(feed.games[0].data_status).toBe("stale_or_incomplete");
		expect(feed.games[0].player_opportunities.EDM).toEqual([]);
	});

	test("league relative tactical signals", () => {
		const offense = { cf60: 70, xgf60: 3.5, ff60: 56, hdf60: 14 };
		const defense = { ca60: 72, xga60: 3.6, fa60: 55, hda60: 15 };
		const peerValues = {
			cf60: [40, 50, 60, 70],
			ca60: [40, 50, 60, 72],
			xgf60: [1, 2, 3, 3.5],
			xga60: [1, 2, 3, 3.6],
			ff60: [35, 40, 50, 56],
			fa60: [35, 40, 50, 55],
			hdf60: [4, 7, 10, 14],
			hda60: [4, 7, 10, 15],
		};
		const signals = classifyForShots(offense, defense, peerValues);
		expect(signals).toHaveLength(4);
		expect(signals[0]).toContain("shot-attempt pressure");
	});

	test("relative advantage despite no pressure trigger", () => {
		const van = { xg_share: 0.4099, xgf60: 1.951, xga60: 2.809 };
		const vgk = { xg_share: 0.5141, xgf60: 2.425, xga60: 2.291 };
		const formVan = Array.from({ length: 10 }, () => ({ result: "L" }));
		const formVgk = Array.from({ length: 10 }, () => ({ result: "W" }));
		const assessment = assessMatchup(
			van,
			vgk,
			{ xg_share: 0.3989 },
			{ xg_share: 0.4574 },
			formVan,
			formVgk,
			"VAN",
			"VGK",
		);
		expect(assessment.lean).toBe("VGK");
		expect(assessment.notes.some((note) => note.includes("51.4%"))).toBe(true);
		expect(assessment.notes.some((note) => note.includes("below 50%"))).toBe(true);
	});

	test("interest requires agreeing recent and longer term data", () => {
		const baseline = { status: "descriptive_only", lean: "VGK" };
		const win5 = Array.from({ length: 5 }, () => ({ result: "W" }));
		const loss5 = Array.from({ length: 5 }, () => ({ result: "L" }));
		const strong = classifyInterest(
			baseline,
			{ xg_share: 0.37 },
			{ xg_share: 0.58 },
			[...loss5, ...loss5],
			[...loss5, ...win5],
			{},
			"VAN",
			"VGK",
		);
		expect(strong.level).toBe("strong");
		const mixed = classifyInterest(
			baseline,
			{ xg_share: 0.3989 },
			{ xg_share: 0.4574 },
			[...loss5, ...loss5],
			[...loss5, ...win5],
			{},
			"VAN",
			"VGK",
		);
		expect(mixed.level).toBe("mixed");
		expect(mixed.reasons.some((x) => x.includes("L5"))).toBe(true);
		const empty = classifyInterest(
			{ status: "insufficient_data", lean: null },
			null,
			null,
			null,
			null,
			{},
			"VAN",
			"VGK",
		);
		expect(empty.level).toBe("unavailable");
	});

	test("interest is not a betting probability", () => {
		const signal = classifyInterest(
			{ status: "descriptive_only", lean: null },
			null,
			null,
			null,
			null,
			{ away_attacking_home: ["x"], home_attacking_away: [] },
			"VAN",
			"VGK",
		);
		expect(signal.level).toBe("watch");
		expect(signal.label.toLowerCase()).not.toContain("probability");
	});

	test("player evidence alignment and counter signals", () => {
		const aligned = screenPlayerEvidence({ hits: 9, games: 10 }, { hits: 5, games: 5 }, 75, 65, "sog2");
		expect(aligned.tier).toBe("aligned");
		expect(aligned.cautions).toEqual([]);
		const caution = screenPlayerEvidence({ hits: 9, games: 10 }, { hits: 2, games: 5 }, 22, 60, "sog2");
		expect(caution.tier).toBe("mixed");
		expect(caution.cautions.length).toBeGreaterThanOrEqual(2);
		const special = screenPlayerEvidence({ hits: 9, games: 10 }, { hits: 5, games: 5 }, 80, 60, "points1");
		expect(special.tier).toBe("aligned");
		expect(special.cautions.some((x) => x.includes("special teams"))).toBe(true);
	});

	test("balanced market shortlist and sort", () => {
		const markets = ["sog2", "blocks2", "points1", "assists1"] as const;
		const players: ScreenPlayer[] = Array.from({ length: 12 }, (_, i) => ({
			player: `Example ${String(i).padStart(2, "0")}`,
			source_player_id: String(i),
			latest_team: "EDM",
			l5: Object.fromEntries(markets.map((m) => [m, { hits: 4, games: 5 }])),
			l10: Object.fromEntries(markets.map((m) => [m, { hits: 8, games: 10 }])),
		}));
		const peers = Object.fromEntries(["cf60", "ca60", "xgf60", "xga60"].map((key) => [key, [10, 20, 30]]));
		const rates = { cf60: 30, ca60: 30, xgf60: 30, xga60: 30 };
		const listed = choosePlayers(players, "EDM", "PHI", rates, rates, peers);
		expect(listed).toHaveLength(32);
		for (const market of markets) expect(listed.filter((x) => x.market === market)).toHaveLength(8);
		expect(listed[0]).toHaveProperty("screening");
	});

	test("malformed schedule not treated as empty", () => {
		expect(() => parseGames({}, "2026-11-15", now)).toThrow(ValueError);
		expect(() => parseGames({}, "2026-11-15", now)).toThrow(/games array/);
	});
});
