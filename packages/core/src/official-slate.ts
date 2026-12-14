/**
 * Re-fetch and reconcile the complete date-scoped NHL scoreboard (port of
 * src/official_slate_verify.py). Collection failures and started games fail
 * closed; an officially empty date is identified explicitly.
 */
import { canonical } from "./collect.ts";
import { ValueError } from "./errors.ts";
import { isUpcomingState } from "./schemas/derived.ts";
import { assertIsoDay, easternIso, utcIso } from "./time.ts";

export const SCORE_URL = "https://api-web.nhle.com/v1/score";

/** A parsed Python `datetime.fromisoformat` value: epoch ms (wall time as UTC when naive). */
export interface PyDatetime {
	ms: number;
	aware: boolean;
}

const ISO_DATETIME =
	/^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2})(?::?(\d{2})(?::?(\d{2})(?:[.,](\d{1,6}))?)?)?)?(Z|[+-]\d{2}(?::?\d{2}(?::?\d{2}(?:\.\d{1,6})?)?)?)?$/;

/** Python 3.11 `datetime.fromisoformat` for the formats the pipeline meets; throws ValueError like Python. */
export function pyFromIsoformat(value: unknown): PyDatetime {
	if (typeof value !== "string") {
		throw new TypeError(`fromisoformat: argument must be str`);
	}
	const m = ISO_DATETIME.exec(value);
	const invalid = () => new ValueError(`Invalid isoformat string: '${value}'`);
	if (!m) throw invalid();
	const [y, mo, d, h = "0", mi = "0", s = "0", frac = "", zone] = m.slice(1);
	const wall = Date.UTC(+y, +mo - 1, +d, +h, +mi, +s, Number(frac.padEnd(6, "0").slice(0, 3)));
	const probe = new Date(wall);
	if (
		probe.getUTCFullYear() !== +y ||
		probe.getUTCMonth() !== +mo - 1 ||
		probe.getUTCDate() !== +d ||
		+h > 23 ||
		+mi > 59 ||
		+s > 59
	) {
		throw invalid();
	}
	if (zone === undefined) return { ms: wall, aware: false };
	if (zone === "Z") return { ms: wall, aware: true };
	const sign = zone.startsWith("-") ? -1 : 1;
	const digits = zone.slice(1).replaceAll(":", "");
	const offset = (Number(digits.slice(0, 2)) * 60 + Number(digits.slice(2, 4) || "0")) * 60_000;
	return { ms: wall - sign * offset, aware: true };
}

/** Python `utc()` helper: aware start time normalized to UTC. */
function utc(value: unknown): Date {
	const parsed = pyFromIsoformat(typeof value === "string" ? value.replace("Z", "+00:00") : value);
	if (!parsed.aware) throw new ValueError("NHL game start has no timezone");
	return new Date(parsed.ms);
}

export interface OfficialGame {
	id: string;
	away: string;
	home: string;
	start_utc: string;
	game_state: string;
}

type Json = Record<string, unknown>;
const isObject = (value: unknown): value is Json =>
	typeof value === "object" && value !== null && !Array.isArray(value);

function abbrevOf(side: unknown): string {
	const abbrev = isObject(side) ? side.abbrev : undefined;
	if (!abbrev) return "";
	if (typeof abbrev !== "string") throw new TypeError("NHL scoreboard team abbreviation is not text");
	return abbrev;
}

/** Regular-season games whose Eastern start date is `day`, sorted by game id. */
export function officialGames(payload: unknown, day: string): OfficialGame[] {
	if (!isObject(payload) || !Array.isArray(payload.games)) {
		throw new ValueError("NHL scoreboard missing games list");
	}
	const rows: OfficialGame[] = [];
	const ids = new Set<string>();
	const clubs = new Set<string>();
	for (const raw of payload.games) {
		if (!isObject(raw)) throw new ValueError("Malformed NHL scoreboard game");
		if (raw.gameType !== 2) continue; // NHL regular season
		const start = utc(raw.startTimeUTC);
		if (easternIso(start).slice(0, 10) !== day) continue;
		const gid = raw.id ? String(raw.id) : "";
		const away = canonical(abbrevOf(raw.awayTeam));
		const home = canonical(abbrevOf(raw.homeTeam));
		const state = String(raw.gameState || "").toUpperCase();
		if (!gid || !away || !home || away === home || !state) {
			throw new ValueError(`Incomplete official matchup ${gid}`);
		}
		if (ids.has(gid) || clubs.has(away) || clubs.has(home)) {
			throw new ValueError(`Duplicate official NHL game/team for ${gid}`);
		}
		ids.add(gid);
		clubs.add(away);
		clubs.add(home);
		rows.push({ id: gid, away, home, start_utc: utcIso(start), game_state: state });
	}
	return rows.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}

export interface ReconcileResult {
	slate_date_eastern: string;
	source_url: string;
	checked_at_utc: string;
	official_game_count: number;
	generated_game_count: number;
	status: "verified" | "verified_empty" | "incomplete";
	verified: boolean;
	games: { game_id: string | null; verified: boolean; issues: string[] }[];
	issues: string[];
}

/** Compare a generated slate with the official scoreboard; `checkedAt` is the verification instant. */
export function reconcile(slate: Json, official: unknown, checkedAt: Date): ReconcileResult {
	const day = assertIsoDay(slate.slate_date_eastern);
	const expected = officialGames(official, day);
	const observed = slate.games;
	if (!Array.isArray(observed)) throw new ValueError("Matchup slate missing games list");
	const issues: string[] = [];
	if (slate.games_upcoming !== observed.length) {
		issues.push("Generated slate declared game count differs from its actual game records");
	}
	const byId = new Map(expected.map((g) => [g.id, g]));
	const seen = new Set<string>();
	const comparisons: ReconcileResult["games"] = [];
	for (const entry of observed) {
		const game = (isObject(entry) && isObject(entry.game) ? entry.game : {}) as Json;
		const gid = game.id ? String(game.id) : "";
		const problems: string[] = [];
		if (!gid || seen.has(gid)) problems.push("missing or repeated generated game ID");
		seen.add(gid);
		const match = byId.get(gid);
		if (match === undefined) {
			problems.push("game absent from independent official date scoreboard");
		} else {
			for (const key of ["away", "home"] as const) {
				if (canonical(String(game[key] || "")) !== match[key]) {
					problems.push(`${key} team disagrees with official NHL scoreboard`);
				}
			}
			try {
				if (utc(game.start_utc).getTime() !== utc(match.start_utc).getTime()) {
					problems.push("scheduled UTC start differs from official NHL scoreboard");
				}
			} catch {
				problems.push("generated start timestamp missing or invalid");
			}
			if (game.game_state !== match.game_state) {
				problems.push("game state differs from official NHL scoreboard");
			}
		}
		if (problems.length) issues.push(`${gid || "unknown"}: ${problems.join(", ")}`);
		comparisons.push({ game_id: gid || null, verified: !problems.length, issues: problems });
	}
	for (const game of expected) {
		if (!seen.has(game.id)) issues.push(`${game.id}: official NHL game missing from generated slate`);
		if (!isUpcomingState(game.game_state) || utc(game.start_utc).getTime() <= checkedAt.getTime()) {
			issues.push(`${game.id}: official game is no longer safely pregame`);
		}
	}
	let status: ReconcileResult["status"];
	if (!expected.length) status = !issues.length && !observed.length ? "verified_empty" : "incomplete";
	else status = !issues.length ? "verified" : "incomplete";
	return {
		slate_date_eastern: day,
		source_url: `${SCORE_URL}/${day}`,
		checked_at_utc: utcIso(checkedAt),
		official_game_count: expected.length,
		generated_game_count: observed.length,
		status,
		verified: status === "verified",
		games: comparisons,
		issues,
	};
}
