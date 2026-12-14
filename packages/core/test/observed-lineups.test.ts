import { describe, expect, test } from "bun:test";
import { ValueError } from "../src/errors.ts";
import { normalizedName } from "../src/names.ts";
import {
	collectLineups,
	observedDay,
	parseGame,
	rosterMap,
	sourceIssueType,
	textFromHtml,
} from "../src/observed-lineups.ts";

// Expected values below were produced by the legacy Python (src/observed_lineups.py) on the same inputs.

const player = (id: number, first: string, last: string, sweaterNumber: number) => ({
	id,
	firstName: { default: first },
	lastName: { default: last },
	sweaterNumber,
});
const forwards = [
	player(1, "Anze", "Kopitar", 11),
	player(2, "Adrian", "Kempe", 9),
	player(3, "Kevin", "Fiala", 22),
	player(4, "Quinton", "Byfield", 55),
	player(5, "Elias", "Pettersson", 40),
];
const defensemen = [
	player(6, "Drew", "Doughty", 8),
	player(7, "Mikey", "Anderson", 44),
	player(8, "Elias", "Pettersson", 25),
	player(9, "Jordan", "Spence", 21),
];
const goalies = [{ firstName: { default: "Darcy" }, lastName: { default: "Kuemper" } }];
const LAK = { forwards, defensemen, goalies, last_game_date: "2026-11-15" };
const BOS = { forwards, defensemen, goalies, last_game_date: "2026-11-14" };
const PAGE =
	"<html><head><script>window.x='Lines from last game'</script></head><body>" +
	"<h2>Lines from last game</h2><p>Sun, Nov 15 vs SEA</p><p>LW C RW</p>" +
	"<p>L1 #11 #9 #22 12:30 together at 5-on-5</p><p>L2 #55 #40 #11 08:00 together at 5-on-5</p>" +
	"<p>D1 #8 #44 14:00 together at 5-on-5</p><p>D2 #25 #21 10:00 together at 5-on-5</p>" +
	"<p>PP1 Kopitar C Kempe LW Fiala RW Doughty D Byfield C 03:10 together on the power play</p>" +
	"<p>PK1 Kopitar C Kempe L Doughty D Anderson D 01:40 together killing penalties</p>" +
	"<p>PK2 Pettersson D Spence D Byfield C Fiala R 01:00 together killing penalties</p>" +
	"<p>Sat, Nov 14 at TOR</p><p>LW C RW</p><p>L1 #11 #9 #22 12:30 together at 5-on-5</p>" +
	"<p>Behind the bench</p></body></html>";
const GAME = { id: "2026020001", away: "LAK", home: "BOS" };

describe("textFromHtml (Python HTMLParser visible text)", () => {
	test("decodes entities, hides script/style and joins stripped chunks", () => {
		expect(
			textFromHtml("<p>Hello &amp; welcome</p><script>var x='<p>no</p>';</script><style>p{}</style><p>Bye</p>"),
		).toBe("Hello & welcome Bye");
		expect(textFromHtml("<div>  a  </div>\n<div>b&nbsp;c &copy 2026 &bogus; &#8217;s &#x41;</div>")).toBe(
			"a b\u00a0c © 2026 &bogus; ’s A",
		);
		expect(textFromHtml("<p>first</p><a href='x>y'>link</a> &notit; &#128; &#0;")).toBe("first link ¬it; € �");
		expect(textFromHtml("<br/>one<img src=x />two</p >three</ notatag>four")).toBe("one two three four");
	});

	test("comments, declarations and stray '<' behave like the stdlib parser", () => {
		expect(textFromHtml("a < b <!-- hidden --> c <!DOCTYPE html> d <?pi x?> e")).toBe("a < b c d e");
	});

	test("an unfinished trailing reference or unterminated script stops the single feed()", () => {
		expect(textFromHtml("<p>Tom &amp Jerry</p> tail &amp")).toBe("Tom & Jerry");
		expect(textFromHtml("<p>x</p><script>unterminated")).toBe("x");
	});
});

describe("observedDay", () => {
	test("takes the last dated observation and rolls December into a January slate", () => {
		expect(observedDay("Sat, Nov 14 vs CGY", "2026-11-17")).toBe("2026-11-14");
		expect(observedDay("Wed Dec 31 at BOS", "2027-01-05")).toBe("2026-12-31");
	});

	test("future-looking, impossible or missing dates fail closed", () => {
		expect(() => observedDay("Sat, Nov 14 vs CGY", "2027-01-05")).toThrow(
			"Source's observed game is not prior to slate",
		);
		expect(() => observedDay("Wed Dec 31 at BOS", "2026-11-17")).toThrow(
			"Source's observed game is not prior to slate",
		);
		expect(() => observedDay("Mon, Nov 31 at X", "2026-11-17")).toThrow("day is out of range for month");
		expect(() => observedDay("nothing", "2026-11-17")).toThrow("Last completed game date missing from source");
		expect(() => observedDay("Sat, Sep 12 vs CGY", "2026-11-17")).toThrow(
			"Source observation too old for previous completed game",
		);
	});
});

describe("rosterMap", () => {
	test("labels identical display names by jersey and keys surnames by role", () => {
		const { jerseys, surnames, goalies: names } = rosterMap(LAK);
		expect(jerseys).toEqual({
			"11": "Anze Kopitar",
			"9": "Adrian Kempe",
			"22": "Kevin Fiala",
			"55": "Quinton Byfield",
			"40": "Elias Pettersson (#40)",
			"8": "Drew Doughty",
			"44": "Mikey Anderson",
			"25": "Elias Pettersson (#25)",
			"21": "Jordan Spence",
		});
		expect(surnames.get("pettersson\u0000F")).toEqual(["Elias Pettersson (#40)"]);
		expect(surnames.get("pettersson\u0000D")).toEqual(["Elias Pettersson (#25)"]);
		expect(names).toEqual(["Darcy Kuemper"]);
	});

	test("prefers the reconciled last-game skaters, resolving full names by player id", () => {
		const { jerseys } = rosterMap({
			forwards,
			last_game_skaters: [
				{ name: "A. Kopitar", sweaterNumber: 11, position: "F", playerId: 1 },
				{ name: "J. Callahan", sweaterNumber: 77, position: "D", playerId: 99 },
			],
		});
		expect(jerseys).toEqual({ "11": "Anze Kopitar", "77": "J. Callahan" });
	});

	test("names normalize like daily_readiness.normalized_name", () => {
		expect(normalizedName("  Tim Stützle ")).toBe("tim stutzle");
		expect(normalizedName("Pierre-Luc Dubois")).toBe("pierre luc dubois");
		expect(normalizedName("Weiß")).toBe("weiss");
	});
});

describe("parseGame / collectLineups", () => {
	test("strict parse rejects a game when any required unit is missing", () => {
		expect(() => parseGame(PAGE, GAME, { LAK, BOS }, "2026-11-17")).toThrow(ValueError);
		expect(() => parseGame(PAGE, GAME, { LAK, BOS }, "2026-11-17")).toThrow("Missing L3 5v5 source row");
	});

	test("strict collection records per-team failures without partial units", async () => {
		const [, audit] = await collectLineups(
			{ slate_date_eastern: "2026-11-17", games: [{ game: GAME }] },
			{ LAK, BOS: { ...BOS, last_game_date: undefined } },
			async () => PAGE,
		);
		expect(audit.issues).toEqual({
			LAK: "ValueError: Missing L3 5v5 source row",
			BOS: "ValueError: Missing L2 5v5 source row",
		});
		expect(audit.issue_types).toEqual({ LAK: "missing_observed_5v5_line", BOS: "missing_observed_5v5_line" });
		expect(audit.missing_teams).toEqual(["BOS", "LAK"]);
		expect(audit.games_covered).toBe(0);
	});

	test("partial units keep verified lines and record each missing unit", async () => {
		const [profiles, audit] = await collectLineups(
			{ slate_date_eastern: "2026-11-17", games: [{ game: GAME }] },
			{ LAK, BOS },
			async () => PAGE,
			{ allowPartialUnits: true },
		);
		const url = "https://daily.hockey/games/2026020001/lak-at-bos-2026-11-17";
		expect(profiles.source?.url).toBe(url);
		expect(profiles.teams.LAK).toMatchObject({
			forwards: [
				["Anze Kopitar", "Adrian Kempe", "Kevin Fiala"],
				["Quinton Byfield", "Elias Pettersson (#40)", "Anze Kopitar"],
				[],
				[],
			],
			defense: [["Drew Doughty", "Mikey Anderson"], ["Elias Pettersson (#25)", "Jordan Spence"], []],
			goalies: ["Darcy Kuemper"],
			special_teams: [
				[],
				[],
				["Anze Kopitar", "Adrian Kempe", "Drew Doughty", "Mikey Anderson"],
				["Elias Pettersson (#25)", "Jordan Spence", "Quinton Byfield", "Kevin Fiala"],
			],
			lineup_evidence: { scope: "observed_previous_game", observed_date: "2026-11-15", source_url: url },
		});
		expect(profiles.teams.BOS).toMatchObject({
			forwards: [["Anze Kopitar", "Adrian Kempe", "Kevin Fiala"], [], [], []],
			defense: [[], [], []],
			special_teams: [[], [], [], []],
			lineup_evidence: { observed_date: "2026-11-14" },
		});
		expect(audit).toMatchObject({
			games_covered: 1,
			team_count: 2,
			verified_teams: ["BOS", "LAK"],
			missing_teams: [],
			team_page_fallback_teams: [],
			source_urls: [url],
		});
		expect(audit.issues).toEqual({
			"LAK/L3": "Missing L3 5v5 source row",
			"LAK/L4": "Missing L4 5v5 source row",
			"LAK/D3": "Missing D3 5v5 source row",
			"LAK/PP1": "PP1: expected 5 explicit player/position roles",
			"LAK/PP2": "PP2: observation row missing",
			"BOS/L2": "Missing L2 5v5 source row",
			"BOS/L3": "Missing L3 5v5 source row",
			"BOS/L4": "Missing L4 5v5 source row",
			"BOS/D1": "Missing D1 5v5 source row",
			"BOS/D2": "Missing D2 5v5 source row",
			"BOS/D3": "Missing D3 5v5 source row",
			"BOS/PP1": "PP1: observation row missing",
			"BOS/PP2": "PP2: observation row missing",
			"BOS/PK1": "PK1: observation row missing",
			"BOS/PK2": "PK2: observation row missing",
		});
	});

	test("a team observed in two matchups is disqualified", async () => {
		const games = [{ game: GAME }, { game: { ...GAME, id: "2026020002" } }];
		const [profiles, audit] = await collectLineups(
			{ slate_date_eastern: "2026-11-17", games },
			{ LAK, BOS },
			async () => PAGE,
			{ allowPartialUnits: true },
		);
		expect(profiles.teams).toEqual({});
		expect(audit.games_covered).toBe(2);
		expect(audit.issues.LAK).toBe("duplicate team observation across matchups");
		expect(audit.issues.BOS).toBe("duplicate team observation across matchups");
		expect(audit.issue_types.LAK).toBe("source_parse_unverified");
		expect(audit.missing_teams).toEqual(["BOS", "LAK"]);
	});
});

describe("sourceIssueType", () => {
	test("categorizes problems without inferring identities", () => {
		expect(sourceIssueType("Missing L4 5v5 source row")).toBe("missing_observed_5v5_line");
		expect(sourceIssueType("PP2: observation row missing")).toBe("special_team_unit_not_observed");
		expect(sourceIssueType("PK1: expected 4 explicit player/position roles")).toBe(
			"penalty_kill_skater_count_unverified",
		);
		expect(sourceIssueType("PP1: expected 5 explicit player/position roles")).toBe(
			"power_play_skater_count_unverified",
		);
		expect(sourceIssueType("PK1: unresolved surname/role Smith/C")).toBe(
			"official_last_game_player_identity_unresolved",
		);
		expect(sourceIssueType("ValueError: Last completed game date missing from source")).toBe(
			"observation_date_unverified",
		);
		expect(sourceIssueType("ValueError: no independently verified NHL roster")).toBe(
			"official_roster_identity_unverified",
		);
		expect(sourceIssueType("ValueError: Game preview missing complete last-game lines section")).toBe(
			"source_page_structure_unavailable",
		);
		expect(sourceIssueType("ValueError: Team Lines observation does not link to official NHL previous game")).toBe(
			"source_parse_unverified",
		);
	});
});
