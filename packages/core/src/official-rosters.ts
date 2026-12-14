/**
 * Independent NHL current rosters for lineup/player integrity QA (port of
 * src/fetch_official_rosters.py). Current roster membership corroborates team
 * assignment; it does not prove a player will dress or hold a unit.
 */
import { typedErrorText, ValueError } from "./errors.ts";
import { fetchJson, type PipelineContext } from "./fetcher.ts";
import { pyStr } from "./names.ts";
import { NHL_ROOT, scheduleLast10, verifiedGameBoxscore } from "./rolling-pressure.ts";
import type { OfficialRoster } from "./schemas/derived.ts";
import { NhlBoxscoreSchema, NhlClubScheduleSchema, NhlRosterSchema } from "./schemas/sources.ts";

type Json = Record<string, unknown>;
const isObject = (value: unknown): value is Json =>
	typeof value === "object" && value !== null && !Array.isArray(value);

export function rosterUrl(team: string): string {
	return `https://api-web.nhle.com/v1/roster/${team}/current`;
}

async function fetchTeam(ctx: PipelineContext, team: string): Promise<Json> {
	const data = await fetchJson(ctx, rosterUrl(team), "nhl_roster", NhlRosterSchema);
	if (!data.forwards.length || !data.defensemen.length) {
		throw new ValueError(`${team}: unexpected NHL roster shape`);
	}
	return data;
}

export interface LastGameSkaters {
	last_game_date: string;
	last_game_id: number;
	last_game_roster_source: string;
	last_game_skaters: { name: string; sweaterNumber: number; position: "F" | "D"; playerId: number | null }[];
}

/** Use a reconciled official previous game, not a current-roster guess. */
export async function lastCompletedGameSkaters(
	ctx: PipelineContext,
	team: string,
	cutoff: string,
): Promise<LastGameSkaters> {
	const year = Number(cutoff.slice(0, 4)) - (Number(cutoff.slice(5, 7)) < 8 ? 1 : 0);
	const season = `${year}${year + 1}`;
	const schedule = await fetchJson(
		ctx,
		`${NHL_ROOT}/club-schedule-season/${team}/${season}`,
		"nhl_club_schedule",
		NhlClubScheduleSchema,
	);
	const last = scheduleLast10(schedule, team, cutoff);
	if (!last.length) throw new ValueError(`${team}: no completed official game before ${cutoff}`);
	const selected = last[last.length - 1];
	const source = `${NHL_ROOT}/gamecenter/${selected.id}/boxscore`;
	const game = await fetchJson(ctx, source, "nhl_boxscore", NhlBoxscoreSchema);
	if (!verifiedGameBoxscore(game, selected.id) || game.gameDate !== selected.date) {
		throw new ValueError(`${team}: last completed boxscore not reconciled`);
	}
	const side = (["away", "home"] as const).find((s) => {
		const club = game[`${s}Team`];
		return isObject(club) && club.abbrev === team;
	});
	if (!side) throw new ValueError(`${team}: team not in last game`);
	const players = (game.playerByGameStats as Json)[`${side}Team`] as Json;
	const skaters: LastGameSkaters["last_game_skaters"] = [];
	for (const [position, category] of [
		["F", "forwards"],
		["D", "defense"],
	] as const) {
		const group = Object.hasOwn(players, category) ? (players[category] as Json[]) : [];
		for (const p of group) {
			const raw = Object.hasOwn(p, "name") ? p.name : {};
			const name = isObject(raw) ? (Object.hasOwn(raw, "default") ? pyStr(raw.default) : "") : pyStr(raw);
			const sweater = p.sweaterNumber;
			if (!name || sweater === null || sweater === undefined) {
				throw new ValueError(`${team}: incomplete official last-game player identity`);
			}
			skaters.push({
				name,
				sweaterNumber: sweater as number,
				position,
				playerId: (p.playerId as number | undefined) ?? null,
			});
		}
	}
	return {
		last_game_date: selected.date,
		last_game_id: selected.id,
		last_game_roster_source: source,
		last_game_skaters: skaters,
	};
}

/** Every slate club's current roster plus its reconciled previous game; failures are recorded, never confused with absence. */
export async function collectOfficialRosters(
	ctx: PipelineContext,
	slate: { slate_date_eastern: string; games?: { game: { away: string; home: string } }[] },
): Promise<Record<string, OfficialRoster>> {
	const codes = [...new Set((slate.games ?? []).flatMap((g) => [g.game.away, g.game.home]))].sort();
	const result: Record<string, OfficialRoster> = {};
	for (const code of codes) {
		try {
			const current: Json = await fetchTeam(ctx, code);
			try {
				Object.assign(current, await lastCompletedGameSkaters(ctx, code, slate.slate_date_eastern));
			} catch (error) {
				current.last_game_fetch_error = typedErrorText(error, 280);
			}
			result[code] = current as OfficialRoster;
		} catch (error) {
			result[code] = { fetch_error: typedErrorText(error, 300) };
		}
	}
	return result;
}
