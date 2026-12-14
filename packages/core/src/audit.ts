/** Port of src/audit.py: validate a collector snapshot and summarize its coverage. */
import { isNumber } from "./py.ts";
import type { AuditReport, CollectorSnapshot } from "./schemas/derived.ts";
import { daysBetween } from "./time.ts";

/** Python `AssertionError` raised by the legacy `assert` statements (same messages). */
export class AuditAssertionError extends Error {
	override name = "AssertionError";
}

const REQUIRED = ["xgf60", "xga60", "cf60", "ca60", "ff60", "fa60", "hdf60", "hda60"] as const;
const SHARES = ["xg_share", "corsi_share", "fenwick_share"] as const;

function check(condition: boolean, message = ""): asserts condition {
	if (!condition) throw new AuditAssertionError(message);
}

export function auditSnapshot(data: CollectorSnapshot): AuditReport {
	const issues: string[] = [];
	check(data.schema_version === "mainer-collector-v1", "Unsupported collector schema");
	check(data.players.length >= 100, "Unusually few players");
	check(Object.keys(data.teams).length === 32, "Expected all 32 NHL team slots");
	const latest: string[] = [];
	const complete5: string[] = [];
	const complete10: string[] = [];
	for (const name of Object.keys(data.teams).sort()) {
		const team = data.teams[name];
		const last = team.last_date;
		if (last) {
			check(last <= data.as_of, `${name}: game date after snapshot`);
			latest.push(last);
		}
		for (const [n, group] of [
			[5, complete5],
			[10, complete10],
		] as const) {
			const w = n === 5 ? team.l5 : team.l10;
			if (w === null || w === undefined) continue;
			check(w.games === n, `${name}: wrong window length`);
			check(new Set(w.game_ids).size === n, `${name}: duplicate game ID in L${n}`);
			check(w.last_date <= data.as_of, `${name}: future window`);
			for (const key of REQUIRED) {
				const val: unknown = w[key];
				check(isNumber(val) && val >= 0, `${name}: missing ${key} in L${n}`);
			}
			for (const key of SHARES) {
				const val = w[key];
				if (val !== null && val !== undefined) check(0 <= val && val <= 1, `${name}: invalid ${key}`);
			}
			group.push(name);
		}
	}
	for (const p of data.players) {
		check(p.games_in_source >= 1);
		for (const [n, w] of [
			[5, p.l5],
			[10, p.l10],
		] as const) {
			if (w === null || w === undefined) continue;
			for (const v of Object.values(w)) {
				check(v.games === n);
				check(0 <= v.hits && v.hits <= n);
				check(0 <= v.rate && v.rate <= 1);
			}
		}
	}
	const ok = Object.values(data.audit.team_5v5_sources).filter((v) => v.status === "ok").length;
	if (ok < 32) issues.push(`MoneyPuck unavailable for ${32 - ok} team(s)`);
	if (complete10.length < 32) issues.push(`Only ${complete10.length}/32 teams have complete L10 tactical windows`);
	if (!latest.length) throw new AuditAssertionError("No 5v5 dates");
	const newest = latest.reduce((m, d) => (d > m ? d : m));
	const age = daysBetween(newest, data.as_of);
	if (age > 3) issues.push(`Newest 5v5 game is ${age} days older than snapshot`);
	const complete10Set = new Set(complete10);
	return {
		snapshot_as_of: data.as_of,
		latest_5v5_date: newest,
		players: data.players.length,
		skater_games: data.audit.skater_rows,
		"5v5_sources_ok": ok,
		complete_team_l5: complete5.length,
		complete_team_l10: complete10.length,
		missing_team_l10: Object.keys(data.teams)
			.filter((t) => !complete10Set.has(t))
			.sort(),
		warnings: issues,
	};
}

/** The exit check at the end of `src.audit.main`. */
export function auditGate(report: AuditReport): { passed: boolean; failure: string | null } {
	const passed = report["5v5_sources_ok"] >= 28 && report.complete_team_l5 >= 28;
	return { passed, failure: passed ? null : "FAIL: minimum 5v5 team-window threshold unmet" };
}
