import { describe, expect, test } from "bun:test";
import { backtestReport, type FreezeFeed, freeze, resolveCandidate, skaterIndex } from "../src/backtest.ts";
import type { PregameCandidate } from "../src/schemas/derived.ts";
import type { CsvRow } from "../src/schemas/sources.ts";

function feed(): FreezeFeed {
	return {
		schema_version: "mainer-matchups-v1",
		slate_date_eastern: "2026-11-15",
		generated_at_utc: "2026-11-15T17:00:00+00:00",
		data_snapshot_as_of: "2026-11-15",
		slate_shortlist_method: "Observed historical evidence",
		games: [
			{
				game: { id: "2026020311", away: "EDM", home: "PHI", start_utc: "2026-11-16T00:00:00+00:00", game_state: "FUT" },
				data_status: "ready",
			},
		],
		slate_shortlist: [
			{
				game_id: "2026020311",
				away: "EDM",
				home: "PHI",
				team: "EDM",
				player: "Example Skater",
				source_player_id: "100",
				market: "sog2",
				l10_hits: 8,
				l10_games: 10,
				l5_hits: 4,
				l5_games: 5,
				evidence_tier: "aligned",
				momentum: "rising",
				opponent_percentile: 66.7,
			},
		],
	};
}

const candidate = () => feed().slate_shortlist?.[0] as unknown as PregameCandidate;

function resultRow(shots = 3): CsvRow {
	return {
		Season: "2026-27",
		Date: "2026-11-15",
		Player: "Example Skater",
		ID: "100",
		Team: "EDM",
		Opp: "PHI",
		Shots: String(shots),
		"Blocked Shots": "1",
		Goals: "0",
		Assists: "0",
	};
}

describe("ProspectiveBacktest", () => {
	test("freeze immutable first observation", () => {
		const first = feed();
		const { archive: frozen, created } = freeze(first, null);
		expect(created).toBe(true);
		const snapshot = JSON.parse(JSON.stringify(frozen));
		(first.slate_shortlist?.[0] as Record<string, unknown>).l10_hits = 10;
		const again = freeze(first, frozen);
		expect(again.created).toBe(false);
		expect(JSON.parse(JSON.stringify(again.archive))).toEqual(snapshot);
		expect(snapshot.candidates[0].l10_hits).toBe(8);
	});

	test("reject post-start capture", () => {
		const updated = feed();
		updated.generated_at_utc = "2026-11-16T01:00:00+00:00";
		expect(freeze(updated, null)).toEqual({ archive: null, created: false });
	});

	test("verified hit and miss and unknown player", () => {
		const cand = candidate();
		const indexed = skaterIndex([resultRow(3)], "2026-27");
		const hit = resolveCandidate(cand, "2026-11-15", indexed, new Set(["2026020311"]), "2026-11-16");
		expect(hit.status).toBe("hit");
		expect(hit.actual).toBe(3);
		const miss = resolveCandidate(
			cand,
			"2026-11-15",
			skaterIndex([resultRow(1)], "2026-27"),
			new Set(["2026020311"]),
			"2026-11-16",
		);
		expect(miss.status).toBe("miss");
		const unknown = resolveCandidate(cand, "2026-11-15", new Map(), new Set(["2026020311"]), "2026-11-16");
		expect(unknown.status).toBe("unverified");
		expect(unknown.hit).toBeNull();
	});

	test("no outcome without confirmed final and no same-day lookahead", () => {
		const cand = candidate();
		const rows = skaterIndex([resultRow()], "2026-27");
		expect(resolveCandidate(cand, "2026-11-15", rows, new Set(), "2026-11-16").status).toBe("pending");
		expect(resolveCandidate(cand, "2026-11-15", rows, new Set(["2026020311"]), "2026-11-15").status).toBe("pending");
	});

	test("denominator excludes unverified", () => {
		const cand = candidate();
		const archive = {
			schema_version: "mainer-pregame-v1",
			slate_date_eastern: "2026-11-15",
			candidates: [cand, { ...cand, source_player_id: "404", market: "blocks2" }],
		};
		const { report } = backtestReport([archive], [resultRow()], new Set(["2026020311"]), "2026-11-16");
		expect(report.summary.screened).toBe(2);
		expect(report.summary.resolved).toBe(1);
		expect(report.summary.hits).toBe(1);
		expect(report.summary.unverified).toBe(1);
		expect(report.summary.observed_hit_rate).toBe(1);
	});
});
