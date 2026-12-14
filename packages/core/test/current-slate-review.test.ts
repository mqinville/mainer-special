import { describe, expect, test } from "bun:test";
import { buildCurrentSlateReview, type CollectOne, fetchAssets } from "../src/current-slate-review.ts";
import { ValueError } from "../src/errors.ts";
import type { FormGame } from "../src/schemas/derived.ts";

type Json = Record<string, unknown>;

interface Probe extends Json {
	date_eastern: string;
	games: number;
	matchups: Json[];
	teams: Record<string, Json>;
}

function probe(): Probe {
	return {
		schema: "mainer-current-slate-source-probe-v1",
		date_eastern: "2026-11-17",
		publication_ready: false,
		official_scoreboard: "https://api-web.nhle.com/v1/score/2026-11-17",
		games: 1,
		teams_expected: 2,
		matchups: [
			{ id: "2026020301", away: "ANA", home: "BOS", start_utc: "2026-11-17T23:00:00+00:00", game_state: "FUT" },
		],
		teams: {
			ANA: { status: "incomplete", blockers: ["verified_observed_pp_pk_missing"] },
			BOS: { status: "source_complete_for_probe", blockers: [] },
		} as Record<string, Json>,
	};
}

describe("CurrentSlateMatchups", () => {
	// Python also asserts eligible_coverage(...) and render(...) HTML; the web slice ports those.
	test("build all matchups without fabrication", () => {
		const data = buildCurrentSlateReview(probe(), { generatedAt: "2026-11-17T17:00:00Z" });
		expect(data.review_only).toBe(true);
		expect(data.publication_ready).toBe(false);
		expect(data.games_upcoming).toBe(1);
		expect(data.slate_shortlist).toEqual([]);
		const row = data.games[0];
		expect(row.game.home).toBe("BOS");
		expect(row.player_opportunities).toEqual({ ANA: [], BOS: [] });
		expect(row.data_status).toBe("incomplete");
		expect(row.away_team).toEqual({});
		expect(row.review_interest.level).toBe("unavailable");
	});

	// Python also asserts the rendered HTML (logo data URI, formtoken); the web slice ports those.
	test("official team form and logos populate without promoting matchup readiness", async () => {
		const raw = probe();
		const evidence: FormGame[] = Array.from({ length: 10 }, (_, k) => ({
			game_id: String(2026020100 + k),
			date: `2026-11-${String(k + 1).padStart(2, "0")}`,
			opponent: "NYR",
			result: "W",
			score: "4-2",
			finish: "REG",
		}));
		const calls: string[] = [];
		const fakeCollector: CollectOne = (codes, season, cutoff) => {
			expect(codes).toHaveLength(1);
			expect(season).toBe("2026");
			expect(cutoff).toBe("2026-11-17");
			const code = codes[0];
			calls.push(code);
			return {
				teams: { [code]: evidence },
				logo_assets: { [code]: "data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=" },
				audit: { form_ok: [code], form_missing: {}, logos_ok: [code], logos_missing: {} },
			};
		};
		const assets = await fetchAssets(raw, { collectOne: fakeCollector });
		expect(calls.sort()).toEqual(["ANA", "BOS"]);
		const data = buildCurrentSlateReview(raw, { assets, generatedAt: "2026-11-17T17:00:00Z" });
		const game = data.games[0];
		expect(game.last10_form.away).toHaveLength(10);
		expect(game.last10_form.home).toHaveLength(10);
		expect(game.team_logos.away).toContain("base64,");
		expect((data.team_asset_audit as { form_ok: string[] }).form_ok).toContain("ANA");
		expect(game.data_status).toBe("incomplete");
		expect(game.player_opportunities).toEqual({ ANA: [], BOS: [] });
		expect(data.publication_ready).toBe(false);
	});

	test("official assets fetch fail closed by team", async () => {
		const raw = probe();
		const fakeCollector: CollectOne = async (codes) => {
			if (codes[0] === "ANA" && codes.length === 1) throw new Error("simulated NHL API outage");
			return {
				teams: {},
				logo_assets: {},
				audit: {
					form_ok: [],
					form_missing: { BOS: "Unavailable" },
					logos_ok: [],
					logos_missing: { BOS: "Unavailable" },
				},
			};
		};
		const assets = await fetchAssets(raw, { collectOne: fakeCollector });
		expect(assets.teams).toEqual({});
		expect(assets.audit.form_missing).toHaveProperty("ANA");
		expect(assets.audit.logos_missing).toHaveProperty("BOS");
		const data = buildCurrentSlateReview(raw, { assets, generatedAt: "2026-11-17T17:00:00Z" });
		expect(data.games[0].last10_form.away).toEqual([]);
		expect(data.games[0].team_logos.away).toBeNull();
	});

	test("january uses prior NHL season start", async () => {
		const raw = { ...probe(), date_eastern: "2027-01-17" };
		const seasons: string[] = [];
		await fetchAssets(raw, {
			collectOne: (_codes, season) => {
				seasons.push(season);
				return {
					teams: {},
					logo_assets: {},
					audit: { form_ok: [], form_missing: {}, logos_ok: [], logos_missing: {} },
				};
			},
		});
		expect(seasons).toEqual(["2026", "2026"]);
	});

	test("different game or team fails closed", () => {
		for (const kind of ["game", "duplicate", "missing_team", "ready"]) {
			const report = probe();
			if (kind === "game") report.games = 2;
			else if (kind === "duplicate") report.matchups[0].home = "ANA";
			else if (kind === "missing_team") delete report.teams.BOS;
			else if (kind === "ready") report.publication_ready = true;
			expect(() => buildCurrentSlateReview(report), kind).toThrow(ValueError);
		}
	});

	test("source report is not mutated", () => {
		const report = probe();
		const old = structuredClone(report);
		buildCurrentSlateReview(report);
		expect(report).toEqual(old);
	});
});
