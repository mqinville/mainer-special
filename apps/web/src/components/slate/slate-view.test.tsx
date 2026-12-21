import { describe, expect, test } from "bun:test";
import { fixtureDir, loadExpected } from "@mainer/core/fixtures/replay";
import {
	BacktestReportSchema,
	HobbyBriefingSchema,
	type MatchupFeed,
	MatchupFeedSchema,
} from "@mainer/core/schemas/derived";
import { renderToString } from "react-dom/server";
import type { SlateDocument, SlatePageData } from "#/lib/documents";
import { type LeadsSearch, leadsSearchSchema, type SlateSearch, slateSearchSchema } from "#/lib/search";
import { NO_RESEARCH_MESSAGE } from "./day-page";
import { LeadsView } from "./leads-view";
import { SlateView } from "./slate-view";
import { HOBBY_BANNER, REVIEW_ONLY_BANNER } from "./status";
import { TrackRecordView } from "./track-record-view";

const DAY = "2026-12-13";
const hobby = HobbyBriefingSchema.parse(loadExpected(fixtureDir(DAY), "hobby_briefing"));
const pregame = MatchupFeedSchema.parse(loadExpected(fixtureDir(DAY), "matchups"));
const backtest = BacktestReportSchema.parse(loadExpected(fixtureDir(DAY), "backtest_results"));
const noGames = HobbyBriefingSchema.parse(loadExpected(fixtureDir("2026-11-20"), "hobby_briefing"));
const defaults: SlateSearch = slateSearchSchema.parse({});

function hobbyDocument(envelope: typeof hobby): SlateDocument {
	const { briefing, ...meta } = envelope;
	return {
		kind: "hobby",
		documentId: 1,
		updatedAt: "2026-12-13T23:00:00+00:00",
		feed: briefing,
		hobby: {
			slate_date_eastern: meta.slate_date_eastern,
			generated_at_utc: meta.generated_at_utc,
			quality: meta.quality,
		},
	};
}

function pageData(document: SlateDocument | null, day = DAY): SlatePageData {
	return {
		day,
		today: DAY,
		availableDays: [DAY, "2026-11-20"],
		document,
		documentError: null,
		backtest,
		backtestError: null,
		runtime: "Bun test",
	};
}

/** Server markup with React's text-node separators removed, so assertions read like the page text. */
function render(data: SlatePageData, search: Partial<SlateSearch> = {}): string {
	return renderToString(
		<SlateView data={data} search={{ ...defaults, ...search }} onSearch={() => {}} onDay={() => {}} />,
	).replaceAll("<!-- -->", "");
}

function renderLeads(data: SlatePageData, search: Partial<LeadsSearch> = {}): string {
	return renderToString(
		<LeadsView
			data={data}
			search={{ ...leadsSearchSchema.parse({}), ...search }}
			onSearch={() => {}}
			onInspect={() => {}}
			onDay={() => {}}
		/>,
	).replaceAll("<!-- -->", "");
}

function renderTrackRecord(data: SlatePageData): string {
	return renderToString(<TrackRecordView data={data} onDay={() => {}} />).replaceAll("<!-- -->", "");
}

/** Port of build_current_slate_review: official matchups only, nothing else sourced. */
function reviewOnlyFeed(): MatchupFeed {
	const source = pregame.games[0];
	return {
		...pregame,
		review_only: true,
		publication_ready: false,
		source_status: "incomplete_current_slate_coverage",
		slate_shortlist: [],
		games: [
			{
				game: source.game,
				data_status: "incomplete",
				last10_form: { away: null, home: null },
				team_logos: { away: null, home: null },
				away_team: {},
				home_team: {},
				tactical_signals: { away_attacking_home: [], home_attacking_away: [] },
				matchup_assessment: { status: "insufficient_data", lean: null, notes: [] },
				review_interest: { level: "unavailable", label: "Data incomplete", reasons: [] },
				player_opportunities: { [source.game.away]: [], [source.game.home]: [] },
			},
		],
		games_upcoming: 1,
	};
}

const CBJ_NYR = 2026020528;

describe("Slate render", () => {
	test("hobby landing renders status, games and provenance in order", () => {
		const html = render(pageData(hobbyDocument(hobby)));
		const ids = ["feed-status", "section-slate", "build-provenance"];
		const positions = ids.map((id) => html.indexOf(`id="${id}"`));
		expect(positions.every((position) => position >= 0)).toBe(true);
		expect([...positions].sort((a, b) => a - b)).toEqual(positions);
		// Hobby banner and coverage live behind the status pill, still in the page.
		expect(html).toContain(HOBBY_BANNER);
		expect(html).toContain("HOBBY BRIEFING");
		expect(html).toContain("Research coverage · 2026-12-13");
		expect(html).toContain("MoneyPuck.com");
		expect(html).toContain("noncommercial");
		expect(html).toContain("not a betting recommendation");
		// Matchup sections, leads and the track record live on their own pages.
		expect(html).not.toContain('id="section-player-intelligence"');
		expect(html).not.toContain('id="section-shortlist"');
		expect(html).not.toContain('id="section-validation"');
	});

	test("game cards show stored review interest, its first reason and lead counts", () => {
		const html = render(pageData(hobbyDocument(hobby)));
		expect(html).toContain("Strong alignment");
		expect(html).toContain("CAR leads multiple L10 5v5 comparisons");
		expect(html).toMatch(/\d player leads?/);
		expect(html).toContain("Open matchup");
	});

	test("hobby matchup lineups tab renders observed units", () => {
		const html = render(pageData(hobbyDocument(hobby)), { game: CBJ_NYR, tab: "lineups" });
		expect(html).toContain('id="lineups"');
		expect(html).toContain("Lineups · CBJ vs NYR");
		expect(html).toContain("Observed previous game · not confirmed tonight");
		expect(html).toContain("Observed prior game");
		// PP1 observed for CBJ in the previous game.
		expect(html).toContain("Sean Monahan · Adam Fantilli · Valeri Nichushkin · Conor Garland · Ivan Provorov");
		expect(html).toContain("https://daily.hockey/games/2026020528/cbj-at-nyr-2026-12-13");
	});

	test("every legacy matchup section renders under its tab", () => {
		const tabs: ReadonlyArray<readonly [SlateSearch["tab"], string[]]> = [
			["overview", ["section-selected-matchup", "matchup-interpretation", "compare-5v5", "last-five"]],
			["players", ["section-selected-matchup", "section-player-intelligence"]],
			["lineups", ["lineups"]],
			["stats", ["section-team-profile", "contextual-matchup-lens", "recent-tactical-pressure"]],
			["sources", ["feed-status", "build-provenance"]],
		];
		for (const [tab, ids] of tabs) {
			const html = render(pageData(hobbyDocument(hobby)), { game: CBJ_NYR, tab });
			for (const id of ids) expect(html).toContain(`id="${id}"`);
			expect(html).toContain("MoneyPuck.com");
			expect(html).toContain("not a betting recommendation");
		}
	});

	test("players tab lists candidates and explains the first one", () => {
		const html = render(pageData(hobbyDocument(hobby)), { game: CBJ_NYR, tab: "players" });
		expect(html).toContain("Players worth a look");
		expect(html).toContain("data-candidate");
		expect(html).toMatch(/Why [^<]+\?/);
		expect(html).toContain("Cross-market opportunities");
	});

	test("review-only document keeps its warning on the slate and in the matchup, with no lineups for pregame feeds", () => {
		const document: SlateDocument = {
			kind: "pregame",
			documentId: 2,
			updatedAt: "2026-12-13T23:00:00+00:00",
			feed: reviewOnlyFeed(),
			hobby: null,
		};
		const landing = render(pageData(document));
		expect(landing).toContain(REVIEW_ONLY_BANNER);
		expect(landing).toContain("UNPUBLISHED SOURCE-COVERAGE REVIEW");
		expect(landing).toContain('id="section-slate"');
		const matchup = render(pageData(document), { game: Number(pregame.games[0].game.id), tab: "lineups" });
		expect(matchup).toContain(REVIEW_ONLY_BANNER);
		expect(matchup).not.toContain('id="lineups"');
		expect(matchup).toContain('id="matchup-interpretation"');
		expect(matchup).toContain("Team data is stale or incomplete; player screening suppressed.");
	});

	test("official team form and logos render as images and form tokens", () => {
		const html = render(pageData(hobbyDocument(hobby)));
		expect(html).toContain('src="data:image/svg+xml;base64,');
		expect(html).toContain('alt="BOS team logo"');
		expect(html).toMatch(/data-form-token="(W|L|OTL)"/);
	});

	test("missing values render as unavailable, never zero", () => {
		const document: SlateDocument = {
			kind: "pregame",
			documentId: 2,
			updatedAt: "2026-12-13T23:00:00+00:00",
			feed: reviewOnlyFeed(),
			hobby: null,
		};
		const game = Number(pregame.games[0].game.id);
		const landing = render(pageData(document));
		const overview = render(pageData(document), { game });
		const stats = render(pageData(document), { game, tab: "stats" });
		expect(landing).toContain("L5 unverified or incomplete");
		expect(landing).toContain("Data incomplete");
		expect(overview).toContain("L10 unverified or incomplete");
		expect(overview).toContain("Insufficient verified team data for a directional assessment");
		expect(overview).toContain("5v5 team window unavailable. No values inferred.");
		expect(overview).toContain("L5 official all-situations boxscore coverage unavailable");
		expect(overview).toContain("Not verified");
		expect(stats).toContain("Complete L5 and L10 5v5 team windows unavailable.");
		expect(stats).toContain("L5 official all-situations boxscore coverage unavailable");
		expect(stats).toContain("verified game count unavailable");
		for (const html of [landing, overview, stats]) {
			// No metric value is drawn for a missing rate.
			expect(html).not.toMatch(/>0\.00?</);
			expect(html).not.toContain(": 0.00");
			expect(html).toContain("navailable");
		}
	});

	test("no-game day renders the explicit empty-slate state", () => {
		const html = render(pageData(hobbyDocument(noGames), "2026-11-20"));
		expect(html).toContain("data-empty-slate");
		expect(html).toContain("No official NHL games for this Eastern date at data collection time.");
		expect(html).not.toContain('id="lineups"');
	});

	test("a day without research renders the explicit state with links to stored days", () => {
		const html = render(pageData(null, "2026-10-01"));
		expect(html).toContain(NO_RESEARCH_MESSAGE);
		expect(html).toContain('href="/slate/2026-12-13"');
		expect(html).toContain('href="/slate/2026-11-20"');
	});

	test("the date strip links neighbouring days and marks stored research", () => {
		const html = render(pageData(hobbyDocument(hobby)));
		expect(html).toContain('href="/slate/2026-12-12"');
		expect(html).toContain('href="/slate/2026-12-14"');
		expect(html).toContain('aria-current="date"');
		expect(html).toContain("· research stored");
	});

	test("a stale day warns that the research is not today's", () => {
		const html = render({ ...pageData(hobbyDocument(noGames), "2026-11-20"), today: DAY });
		expect(html).toContain("Not today&#x27;s slate");
	});
});

describe("Player leads render", () => {
	test("renders status, the shortlist and provenance in order, without games or track record", () => {
		const html = renderLeads(pageData(hobbyDocument(hobby)));
		const ids = ["feed-status", "section-shortlist", "build-provenance"];
		const positions = ids.map((id) => html.indexOf(`id="${id}"`));
		expect(positions.every((position) => position >= 0)).toBe(true);
		expect([...positions].sort((a, b) => a - b)).toEqual(positions);
		expect(html).toContain("6 / 6 candidates");
		expect(html).toContain("MoneyPuck.com");
		expect(html).not.toContain('id="section-slate"');
		expect(html).not.toContain('id="section-validation"');
	});

	test("filters come from the URL: shortlist market and L10 minimum", () => {
		const html = renderLeads(pageData(hobbyDocument(hobby)), { market: "sog2", min: 10 });
		expect(html).toContain("1 / 6 candidates");
	});

	test("review-only warning stays on the leads page", () => {
		const document: SlateDocument = {
			kind: "pregame",
			documentId: 2,
			updatedAt: "2026-12-13T23:00:00+00:00",
			feed: reviewOnlyFeed(),
			hobby: null,
		};
		expect(renderLeads(pageData(document))).toContain(REVIEW_ONLY_BANNER);
	});

	test("a day without research links to stored days' leads", () => {
		const html = renderLeads(pageData(null, "2026-10-01"));
		expect(html).toContain(NO_RESEARCH_MESSAGE);
		expect(html).toContain('href="/leads/2026-12-13"');
		expect(html).toContain('href="/leads/2026-09-30"');
	});
});

describe("Track record render", () => {
	test("renders the screening audit with its date strip and attribution", () => {
		const html = renderTrackRecord(pageData(hobbyDocument(hobby)));
		expect(html).toContain('id="section-validation"');
		expect(html).toContain(`Audit through ${backtest.through_date}.`);
		expect(html).toContain('href="/track-record/2026-12-12"');
		expect(html).toContain("MoneyPuck.com");
		expect(html).not.toContain('id="section-shortlist"');
	});

	test("renders the audit even on a day without stored research", () => {
		const html = renderTrackRecord(pageData(null, "2026-10-01"));
		expect(html).toContain('id="section-validation"');
		expect(html).not.toContain(NO_RESEARCH_MESSAGE);
	});
});

describe("Slate search params", () => {
	test("invalid values fall back to defaults", () => {
		expect(
			slateSearchSchema.parse({
				market: "bogus",
				game: "x",
				sort: "?",
				tab: "nope",
				lens: 3,
			}),
		).toEqual({
			game: undefined,
			market: "all",
			team: "both",
			playerMin: 6,
			sort: "l10",
			q: "",
			all: false,
			tab: "overview",
			lens: "l10",
		});
	});

	test("valid values round-trip", () => {
		const search = {
			game: 2026020528,
			market: "blocks2",
			tab: "stats",
			lens: "l5",
		};
		expect(slateSearchSchema.parse(search)).toMatchObject(search);
	});

	test("leads filters fall back to defaults and round-trip", () => {
		expect(leadsSearchSchema.parse({ market: 7, min: 42 })).toEqual({ market: "all", min: 6 });
		expect(leadsSearchSchema.parse({ market: "points1", min: "8" })).toEqual({ market: "points1", min: 8 });
	});
});
