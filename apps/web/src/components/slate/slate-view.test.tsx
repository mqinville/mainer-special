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
import { type SlateSearch, slateSearchSchema } from "#/lib/search";
import { NO_RESEARCH_MESSAGE, SlateView } from "./slate-view";
import { HOBBY_BANNER, REVIEW_ONLY_BANNER } from "./status";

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

describe("Slate render", () => {
	test("hobby briefing renders hobby banner, slate overview and lineups with observed units", () => {
		const html = render(pageData(hobbyDocument(hobby)), { game: 2026020528 });
		expect(html).toContain(HOBBY_BANNER);
		expect(html).toContain("HOBBY BRIEFING");
		expect(html).toContain('id="section-slate"');
		expect(html).toContain('id="lineups"');
		expect(html).toContain("Lineups · CBJ vs NYR");
		expect(html).toContain("Observed previous game · not confirmed tonight");
		expect(html).toContain("Observed prior game");
		// PP1 observed for CBJ in the previous game.
		expect(html).toContain("Sean Monahan · Adam Fantilli · Valeri Nichushkin · Conor Garland · Ivan Provorov");
		expect(html).toContain("https://daily.hockey/games/2026020528/cbj-at-nyr-2026-12-13");
	});

	test("every major section renders in legacy order", () => {
		const html = render(pageData(hobbyDocument(hobby)));
		const ids = [
			"feed-status",
			"section-slate",
			"section-shortlist",
			"section-selected-matchup",
			"lineups",
			"contextual-matchup-lens",
			"matchup-interpretation",
			"section-player-intelligence",
			"recent-tactical-pressure",
			"section-validation",
			"build-provenance",
		];
		const positions = ids.map((id) => html.indexOf(`id="${id}"`));
		expect(positions.every((position) => position >= 0)).toBe(true);
		expect([...positions].sort((a, b) => a - b)).toEqual(positions);
		expect(html).toContain("MoneyPuck.com");
		expect(html).toContain("noncommercial");
		expect(html).toContain("not a betting recommendation");
	});

	test("review-only document renders an unpublished review warning and no lineups for pregame feeds", () => {
		const document: SlateDocument = {
			kind: "pregame",
			documentId: 2,
			updatedAt: "2026-12-13T23:00:00+00:00",
			feed: reviewOnlyFeed(),
			hobby: null,
		};
		const html = render(pageData(document));
		expect(html).toContain(REVIEW_ONLY_BANNER);
		expect(html).toContain("UNPUBLISHED SOURCE-COVERAGE REVIEW");
		expect(html).toContain('id="section-slate"');
		expect(html).not.toContain('id="lineups"');
		expect(html).toContain("Team data is stale or incomplete; player screening suppressed.");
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
		const html = render(pageData(document));
		expect(html).toContain("Unverified or incomplete");
		expect(html).toContain("Complete L5 and L10 5v5 team windows unavailable.");
		expect(html).toContain("L5 official all-situations boxscore coverage unavailable");
		expect(html).toContain("verified game count unavailable");
		expect(html).toContain("Insufficient verified team data for a directional assessment");
		expect(html).toContain("Data incomplete");
		// No metric value is drawn for a missing rate.
		expect(html).not.toMatch(/>0\.00</);
		expect(html).not.toContain(": 0.00");
		expect(html).toContain("unavailable");
	});

	test("no-game day renders the explicit empty-slate state", () => {
		const html = render(pageData(hobbyDocument(noGames), "2026-11-20"));
		expect(html).toContain("data-empty-slate");
		expect(html).toContain("No official NHL games for this Eastern date at data collection time.");
		expect(html).not.toContain('id="lineups"');
		expect(html).toContain('id="section-validation"');
	});

	test("a day without research renders the explicit state with links to stored days", () => {
		const html = render(pageData(null, "2026-10-01"));
		expect(html).toContain(NO_RESEARCH_MESSAGE);
		expect(html).toContain('href="/slate/2026-12-13"');
		expect(html).toContain('href="/slate/2026-11-20"');
	});

	test("a stale day warns that the research is not today's", () => {
		const html = render({ ...pageData(hobbyDocument(noGames), "2026-11-20"), today: DAY });
		expect(html).toContain("Not today&#x27;s slate");
	});

	test("filters come from the URL: shortlist market and L10 minimum", () => {
		const html = render(pageData(hobbyDocument(hobby)), { shortlistMarket: "sog2", min: 10 });
		expect(html).toContain("1 / 6 candidates");
	});
});

describe("Slate search params", () => {
	test("invalid values fall back to defaults", () => {
		expect(slateSearchSchema.parse({ market: "bogus", min: 42, shortlistMarket: 7, game: "x", sort: "?" })).toEqual({
			game: undefined,
			market: "all",
			min: 6,
			shortlistMarket: "all",
			team: "both",
			playerMin: 6,
			sort: "l10",
			q: "",
			all: false,
		});
	});

	test("valid values round-trip", () => {
		const search = { game: 2026020528, market: "blocks2", min: 8, shortlistMarket: "points1" };
		expect(slateSearchSchema.parse(search)).toMatchObject(search);
	});
});
