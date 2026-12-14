/**
 * Port of src/rolling_pressure.py. Conservative rolling all-situations NHL team
 * boxscore pressure.
 *
 * Only exact last-N completed regular-season games enter a metric. Official team
 * shots are reconciled against every skater's SOG; any missing/ambiguous boxscore
 * suppresses that window instead of substituting an older game or a zero.
 */
import { canonical, pyStr } from "./collect.ts";
import { errorText, ValueError } from "./errors.ts";
import { fetchJson, mapPool, type PipelineContext } from "./fetcher.ts";
import { pyFloat, pyRound } from "./py.ts";
import { isFinalState, type RollingPressure, type RollingWindow } from "./schemas/derived.ts";
import { type NhlBoxscore, NhlBoxscoreSchema, type NhlClubSchedule, NhlClubScheduleSchema } from "./schemas/sources.ts";
import { assertIsoDay } from "./time.ts";

export const NHL_ROOT = "https://api-web.nhle.com/v1";

export interface ScheduledGame {
	id: number;
	date: string;
}
export interface BoxSide {
	team: string;
	shots: number;
	blocks: number;
	goals: number;
}
export interface VerifiedBox {
	away: BoxSide;
	home: BoxSide;
	date: string | null;
}

function integer(value: unknown): number | null {
	if (typeof value === "boolean") return null;
	let result: number;
	try {
		result = pyFloat(value);
	} catch {
		return null;
	}
	if (!Number.isInteger(result) || result < 0 || result > 150) return null;
	return result;
}

const teamOf = (side: { abbrev?: unknown } | null | undefined) => {
	const abbrev = side?.abbrev ?? "";
	if (typeof abbrev !== "string") throw new TypeError("'dict' object has no attribute 'strip'");
	return canonical(abbrev);
};

export function scheduleLast10(payload: Partial<NhlClubSchedule>, team: string, cutoff: string): ScheduledGame[] {
	const games = payload.games;
	if (!Array.isArray(games)) throw new ValueError("Official schedule missing games");
	const selected = new Map<number, ScheduledGame>();
	for (const g of games) {
		if (g.gameType !== 2 || !isFinalState(String(g.gameState ?? "").toUpperCase())) continue;
		const day = g.gameDate;
		if (typeof day !== "string" || day >= cutoff) continue;
		const gameId = g.id;
		const sides = [teamOf(g.awayTeam), teamOf(g.homeTeam)];
		if (!sides.includes(team) || !Number.isInteger(gameId)) continue;
		if (selected.has(gameId as number)) throw new ValueError("Duplicate game in official season schedule");
		selected.set(gameId as number, { id: gameId as number, date: day });
	}
	return [...selected.values()].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.id - b.id)).slice(-10);
}

export function verifiedGameBoxscore(payload: NhlBoxscore, gameId: number): VerifiedBox | null {
	if (payload.id !== gameId || payload.gameType !== 2 || !isFinalState(String(payload.gameState ?? "").toUpperCase())) {
		return null;
	}
	const raw = payload.playerByGameStats;
	if (typeof raw !== "object" || raw === null) return null;
	const out: Partial<Record<"away" | "home", BoxSide>> = {};
	for (const side of ["away", "home"] as const) {
		const club = payload[`${side}Team`] ?? {};
		const abbr = canonical(pyStr(club.abbrev ?? ""));
		const officialSog = integer(club.sog);
		const skaters = raw[`${side}Team`] ?? {};
		const { forwards, defense } = skaters;
		if (!Array.isArray(forwards) || !Array.isArray(defense)) return null;
		const roster = [...forwards, ...defense];
		if (!(15 <= roster.length && roster.length <= 21) || !abbr || officialSog === null) return null;
		const sums = { shots: 0, blocks: 0, goals: 0 };
		for (const row of roster) {
			for (const [field, key] of [
				["sog", "shots"],
				["blockedShots", "blocks"],
				["goals", "goals"],
			] as const) {
				const value = integer(row[field]);
				if (value === null) return null;
				sums[key] += value;
			}
		}
		if (sums.shots !== officialSog) return null;
		out[side] = { team: abbr, ...sums };
	}
	const away = out.away as BoxSide;
	const home = out.home as BoxSide;
	if (away.team === home.team) return null;
	return { away, home, date: payload.gameDate ?? null };
}

export function strictWindow(
	gameIds: readonly ScheduledGame[],
	boxes: ReadonlyMap<number, VerifiedBox | null>,
	code: string,
	n: number,
): RollingWindow {
	const missing: number[] = [];
	const dated: [BoxSide, BoxSide][] = [];
	for (const game of gameIds.slice(-n)) {
		const box = boxes.get(game.id);
		if (!box || box.date !== game.date) {
			missing.push(game.id);
			continue;
		}
		const { away: a, home: h } = box;
		if (code === a.team) dated.push([a, h]);
		else if (code === h.team) dated.push([h, a]);
		else missing.push(game.id);
	}
	const complete = gameIds.length >= n && dated.length === n && !missing.length;
	let metrics: RollingWindow["metrics"] = null;
	if (complete) {
		const avg = (pick: (pair: [BoxSide, BoxSide]) => number) =>
			pyRound(dated.reduce((s, pair) => s + pick(pair), 0) / n, 2);
		metrics = {
			shots_for: avg(([own]) => own.shots),
			shots_against: avg(([, opp]) => opp.shots),
			blocks_for: avg(([own]) => own.blocks),
			blocks_against: avg(([, opp]) => opp.blocks),
			goals_for: avg(([own]) => own.goals),
			goals_against: avg(([, opp]) => opp.goals),
		};
	}
	return {
		expected: n,
		covered: dated.length,
		complete,
		missing_game_ids: missing,
		first_date: gameIds.length >= n ? gameIds[gameIds.length - n].date : null,
		last_date: gameIds.length ? gameIds[gameIds.length - 1].date : null,
		metrics,
	};
}

/** Source-aware retrieval. Fail closed for any missing window, not whole slate. */
export async function buildRollingPressure(
	ctx: PipelineContext,
	codes: readonly string[],
	season: string,
	cutoffDay: string,
): Promise<RollingPressure> {
	assertIsoDay(cutoffDay);
	const codeList = [...new Set(codes.map(canonical))].sort();
	const schedules = new Map<string, ScheduledGame[]>();
	const issues: Record<string, string> = {};
	const startYear = Number.parseInt(String(season).slice(0, 4), 10);
	const seasonId = `${startYear}${startYear + 1}`;
	for (const code of codeList) {
		try {
			const url = `${NHL_ROOT}/club-schedule-season/${code}/${seasonId}`;
			schedules.set(
				code,
				scheduleLast10(await fetchJson(ctx, url, "nhl_club_schedule", NhlClubScheduleSchema), code, cutoffDay),
			);
		} catch (error) {
			schedules.set(code, []);
			issues[code] = `Official schedule unavailable: ${errorText(error, 120)}`;
		}
	}
	const gameIds = [...new Set([...schedules.values()].flatMap((games) => games.map((g) => g.id)))].sort(
		(a, b) => a - b,
	);
	const retrieved = await mapPool(gameIds, 6, async (gameId) => {
		try {
			const url = `${NHL_ROOT}/gamecenter/${gameId}/boxscore`;
			return verifiedGameBoxscore(await fetchJson(ctx, url, "nhl_boxscore", NhlBoxscoreSchema), gameId);
		} catch {
			return null;
		}
	});
	const boxes = new Map(gameIds.map((id, i) => [id, retrieved[i]] as const));
	const teams: RollingPressure["teams"] = {};
	for (const [code, games] of schedules) {
		teams[code] = { l5: strictWindow(games, boxes, code, 5), l10: strictWindow(games, boxes, code, 10) };
	}
	return {
		schema_version: "mainer-all-situations-pressure-v1",
		source: "NHL official club season schedule and gamecenter boxscore",
		as_of: cutoffDay,
		teams,
		audit: {
			official_games_requested: gameIds.length,
			boxscores_verified: retrieved.filter((box) => box !== null).length,
			issues,
		},
	};
}
