/**
 * Port of src/situational_toi.py. NHL per-skater 5v5 / power-play TOI from the
 * published MoneyPuck team skater CSV.
 *
 * Use exact official NHL player ID from verified boxscores, plus game ID and team.
 * Do not infer PP participation from points, shifts or all-situations TOI.
 * Unavailable or stale team CSV => unavailable split, not zero PP minutes.
 */
import { isSourceOrValueError, pyStr } from "./collect.ts";
import { readCsvBytes } from "./csv.ts";
import type { DeploymentResult, SlateTeams, UsageRecord } from "./deployment.ts";
import { errorText, ValueError } from "./errors.ts";
import type { PipelineContext } from "./fetcher.ts";
import { pyFloat, pyMean, pyRound } from "./py.ts";
import type { CollectorSnapshot, SituationalAudit } from "./schemas/derived.ts";
import type { CsvRow } from "./schemas/sources.ts";

export const SKATER_ROOT = "https://moneypuck.com/moneypuck/playerData/teamPlayerGameByGame";
const SITUATIONS: Readonly<Record<string, SituationKind>> = {
	"5on5": "even_strength_5v5",
	"5on4": "power_play_5v4",
};
type SituationKind = "even_strength_5v5" | "power_play_5v4";
export type SituationToi = Partial<Record<SituationKind, number>>;

/** Key of the parsed table: Python's `(game_id, player_id)` tuple. */
export const situationKey = (gameId: string, playerId: string) => `${gameId}/${playerId}`;

export function parseTeamSkaterToi(
	rows: readonly CsvRow[],
	team: string,
	allowedGames: ReadonlySet<string>,
): Map<string, SituationToi> {
	if (!rows.length) throw new ValueError("Empty skater game table");
	const sample = rows[0];
	if (!["playerId", "gameId", "situation", "icetime"].every((c) => c in sample)) {
		throw new ValueError("Missing required player ID/game/situation/icetime columns");
	}
	const records = new Map<string, SituationToi>();
	for (const row of rows) {
		const gid = pyStr(row.gameId ?? "");
		const situation = row.situation;
		if (!allowedGames.has(gid) || situation === undefined || !Object.hasOwn(SITUATIONS, situation)) continue;
		const teamValue = row.playerTeam;
		if (teamValue !== undefined && teamValue !== team) continue;
		const pid = pyStr(row.playerId ?? "");
		if (!/^[0-9]+$/.test(pid)) continue;
		let seconds: number;
		try {
			seconds = pyFloat(row.icetime);
		} catch {
			continue;
		}
		if (!(seconds >= 0 && seconds <= 4000)) continue;
		const key = situationKey(gid, pid);
		const kind = SITUATIONS[situation];
		let entry = records.get(key);
		if (!entry) {
			entry = {};
			records.set(key, entry);
		}
		// Never allow duplicate rows to inflate measured minutes.
		if (kind in entry) throw new ValueError(`Duplicate ${kind} for team ${team} game ${gid} player ${pid}`);
		entry[kind] = seconds;
	}
	if (!records.size) throw new ValueError("No eligible player situation rows");
	return records;
}

/**
 * Update existing official-TOI structure using NHL IDs retained per appearance.
 * Only match official boxscore player ID, game ID, and same team's CSV.
 * Missing 5on4 row is unknown rather than zero: provider row omissions vary.
 */
export function attachSplit(
	usage: Partial<UsageRecord>,
	_team: string,
	parsed: ReadonlyMap<string, SituationToi>,
	recentIds: readonly string[],
): Partial<UsageRecord> {
	const matched: [string, Required<SituationToi>][] = [];
	for (const entry of usage._appearances ?? []) {
		const gid = pyStr(entry.game_id);
		const result = parsed.get(situationKey(gid, pyStr(entry.nhl_player_id ?? "")));
		if (result && result.even_strength_5v5 !== undefined && result.power_play_5v4 !== undefined) {
			matched.push([gid, result as Required<SituationToi>]);
		}
	}
	const recent = new Set(recentIds.slice(-5));
	const earlier = new Set(recentIds.slice(0, -5));
	const recentMatched = matched.filter(([gid]) => recent.has(gid)).map(([, r]) => r);
	const earlierMatched = matched.filter(([gid]) => earlier.has(gid)).map(([, r]) => r);
	const meanOf = (rows: Required<SituationToi>[], kind: SituationKind) => pyMean(rows.map((r) => r[kind]));
	usage.situational_source = "MoneyPuck published team skater game-by-game; ice time in seconds";
	usage.situational_games_verified = matched.length;
	usage.situational_recent_appearances = recentMatched.length;
	usage.situational_prior_appearances = earlierMatched.length;
	if (recentMatched.length >= 3) {
		usage.avg_5v5_toi_last5_min = pyRound(meanOf(recentMatched, "even_strength_5v5") / 60, 2);
		usage.avg_pp_5v4_toi_last5_min = pyRound(meanOf(recentMatched, "power_play_5v4") / 60, 2);
	} else {
		usage.avg_5v5_toi_last5_min = null;
		usage.avg_pp_5v4_toi_last5_min = null;
	}
	if (recentMatched.length >= 3 && earlierMatched.length >= 3) {
		usage.pp_5v4_recent_change_min = pyRound(
			(meanOf(recentMatched, "power_play_5v4") - meanOf(earlierMatched, "power_play_5v4")) / 60,
			2,
		);
		usage.toi_5v5_recent_change_min = pyRound(
			(meanOf(recentMatched, "even_strength_5v5") - meanOf(earlierMatched, "even_strength_5v5")) / 60,
			2,
		);
	} else {
		usage.pp_5v4_recent_change_min = null;
		usage.toi_5v5_recent_change_min = null;
	}
	// Never report 'all other time' as necessarily PK: 4v4, 3v3, etc exist.
	return usage;
}

export async function gatherSituational(
	ctx: PipelineContext,
	snapshot: Pick<CollectorSnapshot, "season" | "teams">,
	slateGames: readonly SlateTeams[],
	deployment: Pick<DeploymentResult, "players">,
): Promise<SituationalAudit> {
	const season = snapshot.season.slice(0, 4);
	const codes = [...new Set(slateGames.flatMap((g) => [g.away, g.home]))].sort();
	const audit: SituationalAudit = { teams_ok: [], teams_missing: {}, players_with_split: 0 };
	const mapping = deployment.players ?? {};
	for (const team of codes) {
		const window = snapshot.teams?.[team]?.l10;
		if (!window || (window.game_ids ?? []).length !== 10) {
			audit.teams_missing[team] = "Insufficient team-game window";
			continue;
		}
		const ids = window.game_ids.map(String);
		let table: Map<string, SituationToi>;
		try {
			const blob = await ctx.fetch(`${SKATER_ROOT}/${season}/regular/skaters/${team}.csv`, "moneypuck_skater_csv");
			table = parseTeamSkaterToi(readCsvBytes(blob), team, new Set(ids));
			audit.teams_ok.push(team);
		} catch (error) {
			if (!isSourceOrValueError(error)) throw error;
			audit.teams_missing[team] = errorText(error, 170);
			continue;
		}
		for (const [key, usage] of Object.entries(mapping)) {
			if (!key.startsWith(`${team}:`)) continue;
			attachSplit(usage, team, table, ids);
			if (usage.avg_5v5_toi_last5_min !== null) audit.players_with_split += 1;
		}
	}
	for (const usage of Object.values(mapping)) delete usage._appearances;
	return audit;
}
