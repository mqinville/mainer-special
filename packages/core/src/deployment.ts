/**
 * Port of src/deployment.py. Best-effort official NHL boxscore deployment
 * evidence, separate from betting screens.
 *
 * Scans the last ten completed TEAM games in the existing MoneyPuck window. The
 * historical source uses unrelated player IDs, so we only match an NHL short
 * boxscore name when its initial + surname is unambiguous on that team's roster.
 * All TOI and shifts are all-situations; no power-play allocation is inferred.
 */
import { errorText, isSourceOrValueError, ValueError } from "./errors.ts";
import { fetchJson, type PipelineContext } from "./fetcher.ts";
import { pyMean, pyRound } from "./py.ts";
import { boxscoreUrl, NHL_ROOT } from "./rolling-pressure.ts";
import {
	type CollectorSnapshot,
	type DeploymentAudit,
	type DeploymentUsage,
	isFinalGame,
	type SituationalAudit,
} from "./schemas/derived.ts";
import { type NhlBoxscore, NhlBoxscoreSchema } from "./schemas/sources.ts";

const BOX_ROOT = `${NHL_ROOT}/gamecenter`;
const NAMESPACES = ["forwards", "defense"] as const;
export const MAX_GAMES = 115;

export interface BoxscoreObservation {
	minutes: number;
	shifts: number;
	nhl_player_id: number | null;
}
export interface Appearance extends BoxscoreObservation {
	game_id: string;
}
/** Usage record while deployment is being assembled; `_appearances` is dropped before output. */
export type UsageRecord = DeploymentUsage & { _appearances?: Appearance[] };
export interface DeploymentResult {
	source: string;
	team_game_window: string;
	player_identity: string;
	players: Record<string, UsageRecord>;
	audit: DeploymentAudit & { situational?: SituationalAudit | { status: "unavailable"; error?: string } };
}
/** A slate game as produced by `parseGames` (only the team codes are read here). */
export interface SlateTeams {
	away: string;
	home: string;
}

/** Sorted unique club codes on a slate. */
export function slateTeams(games: readonly SlateTeams[]): string[] {
	return [...new Set(games.flatMap((g) => [g.away, g.home]))].sort();
}

export function normalize(text: string | null | undefined): string {
	return (text ?? "")
		.normalize("NFKD")
		.replace(/\p{M}/gu, "")
		.toLowerCase()
		.replace(/[^a-z]/g, "");
}

/** E.g. 'Connor McDavid' and 'C. McDavid' -> 'c:mcdavid'. */
export function abbreviatedKey(name: string | null | undefined): string | null {
	const parts = (name ?? "").split(/\s+/).filter(Boolean);
	if (parts.length < 2) return null;
	const first = normalize(parts[0]);
	const surname = normalize(parts.slice(1).join(""));
	if (!first || !surname) return null;
	return `${first[0]}:${surname}`;
}

export function toiMinutes(value: unknown): number | null {
	if (typeof value !== "string" || !/^[0-9]{1,2}:[0-9]{2}$/.test(value)) return null;
	const [mm, ss] = value.split(":").map(Number);
	if (ss >= 60 || mm >= 60) return null;
	return pyRound(mm + ss / 60, 4);
}

export function boxscoreTeamRows(payload: NhlBoxscore, team: string): Record<string, BoxscoreObservation | null> {
	if (!isFinalGame(payload)) throw new ValueError("Game not final");
	const sides = payload.playerByGameStats;
	if (typeof sides !== "object" || sides === null) throw new ValueError("Missing official playerByGameStats");
	let selected: "awayTeam" | "homeTeam" | null = null;
	for (const side of ["awayTeam", "homeTeam"] as const) {
		const abbrev = payload[side]?.abbrev;
		if (abbrev === team || (typeof abbrev === "object" && abbrev.default === team)) {
			selected = side;
			break;
		}
	}
	if (selected === null) throw new ValueError("Requested team not identified in boxscore");
	const players = sides[selected] || {};
	const result: Record<string, BoxscoreObservation | null> = {};
	for (const section of NAMESPACES) {
		for (const row of players[section] ?? []) {
			const name = row.name ?? {};
			const display = typeof name === "object" ? (name.default ?? "") : String(name);
			const key = abbreviatedKey(display);
			const mins = toiMinutes(row.toi);
			const shifts = row.shifts;
			if (!key || mins === null || typeof shifts !== "number" || !Number.isInteger(shifts) || shifts < 0) continue;
			// Multiple skaters with the same initial/surname must not be guessed.
			if (key in result) result[key] = null;
			else result[key] = { minutes: mins, shifts, nhl_player_id: row.playerId ?? null };
		}
	}
	if (!Object.keys(result).length) throw new ValueError("No verified skater TOI in team boxscore");
	return result;
}

/** Only actual appearances in the last 10 team games; do not fill absent games. */
export function summarizeUsage(
	gameRecords: ReadonlyArray<{ game_id: string; minutes: number; shifts: number }>,
	listedGames: readonly string[],
): DeploymentUsage {
	const ordered = listedGames.flatMap((gid) => gameRecords.filter((x) => x.game_id === gid));
	const recentIds = new Set(listedGames.slice(-5));
	const earlierIds = new Set(listedGames.slice(0, 5));
	const recent = ordered.filter((v) => recentIds.has(v.game_id));
	const earlier = ordered.filter((v) => earlierIds.has(v.game_id));
	const avg = (records: typeof ordered, col: "minutes" | "shifts") =>
		records.length ? pyRound(pyMean(records.map((v) => v[col])), 2) : null;
	let delta: number | null = null;
	if (recent.length >= 3 && earlier.length >= 3) {
		delta = pyRound((avg(recent, "minutes") as number) - (avg(earlier, "minutes") as number), 2);
	}
	return {
		source: "NHL official gamecenter boxscores",
		scope: "all-situations time on ice, within last 10 completed team 5v5 games",
		games_available: ordered.length,
		team_games_checked: listedGames.length,
		recent_5_team_games_appearances: recent.length,
		prior_5_team_games_appearances: earlier.length,
		avg_toi_min: avg(ordered, "minutes"),
		avg_toi_last5_team_games_min: avg(recent, "minutes"),
		avg_toi_previous5_team_games_min: avg(earlier, "minutes"),
		toi_recent_change_min: delta,
		avg_shifts: avg(ordered, "shifts"),
		latest_game_id: ordered.length ? ordered[ordered.length - 1].game_id : null,
	};
}

type DeploymentSnapshot = Pick<CollectorSnapshot, "players" | "teams">;

export async function gatherDeployment(
	ctx: PipelineContext,
	snapshot: DeploymentSnapshot,
	slateGames: readonly SlateTeams[],
	{ pauseMs = 250, maxGames = MAX_GAMES }: { pauseMs?: number; maxGames?: number } = {},
): Promise<DeploymentResult> {
	const teams = slateTeams(slateGames);
	const allPlayers = new Map<string, DeploymentSnapshot["players"]>();
	for (const player of snapshot.players ?? []) {
		if (!teams.includes(player.latest_team)) continue;
		const key = abbreviatedKey(player.player);
		if (!key) continue;
		const mapKey = JSON.stringify([player.latest_team, key]);
		const list = allPlayers.get(mapKey);
		if (list) list.push(player);
		else allPlayers.set(mapKey, [player]);
	}
	const uniqueNames = new Map<string, DeploymentSnapshot["players"][number]>();
	for (const [k, v] of allPlayers) if (v.length === 1) uniqueNames.set(k, v[0]);
	const wanted = new Map<string, string[]>();
	for (const team of teams) {
		const window = snapshot.teams[team]?.l10;
		if (window !== null && window !== undefined && (window.game_ids ?? []).length === 10) {
			wanted.set(team, window.game_ids.map(String));
		}
	}
	const gameIds = [...new Set([...wanted.values()].flat())].sort();
	if (gameIds.length > maxGames) {
		throw new ValueError(`Deployment requested ${gameIds.length} boxscores; limit ${maxGames}`);
	}
	const cache = new Map<string, NhlBoxscore>();
	const failed: Record<string, string> = {};
	for (const [index, gid] of gameIds.entries()) {
		if (pauseMs && index) await ctx.sleep(pauseMs);
		try {
			cache.set(gid, await fetchJson(ctx, boxscoreUrl(gid), "nhl_boxscore", NhlBoxscoreSchema));
		} catch (error) {
			if (!isSourceOrValueError(error)) throw error;
			failed[gid] = errorText(error, 160);
		}
	}
	const records = new Map<string, { team: string; pid: string; rows: Appearance[] }>();
	for (const [team, ids] of wanted) {
		for (const gid of ids) {
			const box = cache.get(gid);
			if (box === undefined) continue;
			let roster: Record<string, BoxscoreObservation | null>;
			try {
				roster = boxscoreTeamRows(box, team);
			} catch (error) {
				if (!(error instanceof ValueError || error instanceof TypeError)) throw error;
				failed[`${team}/${gid}`] = errorText(error, 120);
				continue;
			}
			for (const [key, obs] of Object.entries(roster)) {
				const player = uniqueNames.get(JSON.stringify([team, key]));
				if (obs === null || player === undefined) continue;
				const recordKey = JSON.stringify([team, player.source_player_id]);
				let entry = records.get(recordKey);
				if (!entry) {
					entry = { team, pid: player.source_player_id, rows: [] };
					records.set(recordKey, entry);
				}
				entry.rows.push({ game_id: gid, minutes: obs.minutes, shifts: obs.shifts, nhl_player_id: obs.nhl_player_id });
			}
		}
	}
	const output: Record<string, UsageRecord> = {};
	for (const { team, pid, rows } of records.values()) {
		output[`${team}:${pid}`] = { ...summarizeUsage(rows, wanted.get(team) as string[]), _appearances: rows };
	}
	return {
		source: BOX_ROOT,
		team_game_window: "latest 10 team 5v5 regular-season games",
		player_identity: "unique initial + surname on team; no guessed IDs",
		players: output,
		audit: {
			games_requested: gameIds.length,
			games_downloaded: cache.size,
			boxscore_failures: failed,
			players_matched: Object.keys(output).length,
			ambiguous_skater_names: [...allPlayers.values()].filter((v) => v.length > 1).length,
		},
	};
}
