import { describe, expect, test } from "bun:test";
import { AuditAssertionError, auditGate, auditSnapshot } from "../src/audit.ts";
import { TEAMS } from "../src/collect.ts";
import type { CollectorSnapshot } from "../src/schemas/derived.ts";

/** Port of tests/test_dashboard.py `snapshot()`. */
function snapshot(): CollectorSnapshot {
	const window = {
		games: 10,
		first_date: "2026-10-28",
		last_date: "2026-11-14",
		game_ids: Array.from({ length: 10 }, (_, i) => String(i)),
		xgf60: 2.5,
		xga60: 2.0,
		cf60: 50.0,
		ca60: 40.0,
		ff60: 35.0,
		fa60: 30.0,
		hdf60: 8.0,
		hda60: 7.0,
		xg_share: 0.56,
		corsi_share: 0.5556,
		fenwick_share: 0.5385,
	};
	const teams: Record<string, unknown> = {};
	const sources: Record<string, unknown> = {};
	for (const code of TEAMS) {
		teams[code] = {
			last_date: "2026-11-14",
			available_games: 10,
			l5: { ...window, games: 5, game_ids: Array.from({ length: 5 }, (_, i) => String(i)) },
			l10: { ...window },
		};
		sources[code] = { status: "ok" };
	}
	return {
		schema_version: "mainer-collector-v1",
		season: "2026-27",
		as_of: "2026-11-15",
		players: Array.from({ length: 101 }, () => ({
			player: "Example <script>",
			games_in_source: 10,
			last_date: "2026-11-14",
			latest_team: "ANA",
			l5: { sog2: { games: 5, hits: 3, rate: 0.6, mean: 2.5 } },
			l10: { sog2: { games: 10, hits: 8, rate: 0.8, mean: 3 } },
		})),
		teams,
		audit: { skater_rows: 200, warnings: [], generated_at_utc: "2026-11-15T19:00:00Z", team_5v5_sources: sources },
	} as unknown as CollectorSnapshot;
}

describe("Snapshot audit", () => {
	test("audit full coverage", () => {
		const output = auditSnapshot(snapshot());
		expect(output["5v5_sources_ok"]).toBe(32);
		expect(output.complete_team_l10).toBe(32);
		expect(auditGate(output)).toEqual({ passed: true, failure: null });
	});

	test("audit rejects invalid metrics", () => {
		const snap = snapshot();
		(snap.teams.ANA.l10 as { xgf60: number }).xgf60 = -1;
		expect(() => auditSnapshot(snap)).toThrow(AuditAssertionError);
		expect(() => auditSnapshot(snap)).toThrow("ANA: missing xgf60 in L10");
	});
});
