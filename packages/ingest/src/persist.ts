/**
 * Normalized-table persistence. Pure mappers turn pipeline records and captured
 * source bodies into rows; `upsertRows` writes them in batches, idempotently
 * (primary-key conflicts update to the newest observation).
 */
import { canonical, TEAMS } from "@mainer/core/collect";
import { readCsvBytes } from "@mainer/core/csv";
import { toiMinutes } from "@mainer/core/deployment";
import { typedErrorText } from "@mainer/core/errors";
import { decodeText } from "@mainer/core/fetcher";
import { officialGames } from "@mainer/core/official-slate";
import { matchPlayerIdentities } from "@mainer/core/player-identity";
import { pyFloat } from "@mainer/core/py";
import { verifiedGameBoxscore } from "@mainer/core/rolling-pressure";
import { isFinalState, type LineupProfiles, type OfficialRoster, type SkaterGame } from "@mainer/core/schemas/derived";
import { type CsvRow, NhlBoxscoreSchema, NhlScoreSchema } from "@mainer/core/schemas/sources";
import { isIsoDay } from "@mainer/core/time";
import { type Db, gameIdNumber } from "@mainer/db/repo";
import {
	games,
	goalieGameLogs,
	lineupObservations,
	playerBoxscoreUsage,
	playerIdentity,
	playerSituationalToi,
	rosters,
	skaterGameLogs,
	teamBoxscoreGames,
	teamGame5v5,
} from "@mainer/db/schema";
import { eq, getTableColumns, isNotNull, type SQL, sql } from "drizzle-orm";
import type { PgColumn, PgInsertValue, PgTable } from "drizzle-orm/pg-core";
import type { FetchRecorder } from "./http.ts";

export type SkaterLogRow = typeof skaterGameLogs.$inferInsert;
export type GoalieLogRow = typeof goalieGameLogs.$inferInsert;
export type TeamGame5v5Row = typeof teamGame5v5.$inferInsert;
export type TeamBoxscoreRow = typeof teamBoxscoreGames.$inferInsert;
export type BoxscoreUsageRow = typeof playerBoxscoreUsage.$inferInsert;
export type SituationalToiRow = typeof playerSituationalToi.$inferInsert;
export type GameRow = typeof games.$inferInsert;
export type RosterRow = typeof rosters.$inferInsert;
export type LineupRow = typeof lineupObservations.$inferInsert;

/** Structural shape of `parseTeamGames` output (core collect). */
export interface TeamGameLike {
	date: string;
	game_id: string;
	seconds: number;
	raw: CsvRow;
}

const KNOWN_TEAMS: ReadonlySet<string> = new Set(TEAMS);
const SMALLINT_MAX = 32_767;

/** Non-negative integer that fits a smallint; anything else is missing (never zero). */
function count(value: unknown): number | null {
	return typeof value === "number" && Number.isInteger(value) && value >= 0 && value <= SMALLINT_MAX ? value : null;
}

/** Like legacy `collect.number` (empty/absent → null, non-finite → null) but unparseable text is also null, not an error. */
function metric(value: string | undefined): number | null {
	if (value === undefined || value === "") return null;
	try {
		const parsed = pyFloat(value);
		return Number.isFinite(parsed) ? parsed : null;
	} catch {
		return null;
	}
}

function abbrevText(value: unknown): string {
	if (typeof value === "string") return value;
	if (value && typeof value === "object" && "default" in value && typeof value.default === "string")
		return value.default;
	return "";
}

// ---------------------------------------------------------------- pure mappers

export function skaterLogRows(
	skaters: readonly SkaterGame[],
	season: string,
	releaseDate: string | null,
	sourceFetchId: number | null,
): SkaterLogRow[] {
	return skaters
		.filter((s) => s.team.length === 3)
		.map((s) => ({
			sourcePlayerId: s.source_player_id,
			gameDate: s.date,
			team: s.team,
			opponent: s.opponent,
			season,
			player: s.player,
			position: s.position,
			goals: s.goals,
			assists: s.assists,
			points: s.points,
			shots: s.shots,
			blocks: s.blocks,
			sourceFetchId,
			releaseDate,
		}));
}

/** Raw provider goalie rows; rows without an ID, ISO date or team cannot be keyed and are skipped. */
export function goalieLogRows(
	rows: readonly CsvRow[],
	releaseDate: string | null,
	sourceFetchId: number | null,
): GoalieLogRow[] {
	const out: GoalieLogRow[] = [];
	for (const row of rows) {
		const id = row.ID?.trim();
		const date = row.Date;
		const team = row.Team ? canonical(row.Team) : "";
		if (!id || !isIsoDay(date) || !team) continue;
		out.push({
			sourcePlayerId: id,
			gameDate: date,
			team,
			opponent: row.Opp ? canonical(row.Opp) : null,
			season: row.Season ?? null,
			player: row.Player ?? null,
			row,
			sourceFetchId,
			releaseDate,
		});
	}
	return out;
}

export function teamGameRows(
	teamGames: Readonly<Record<string, readonly TeamGameLike[]>>,
	sourceFetchIdForTeam: (team: string) => number | null,
): TeamGame5v5Row[] {
	const out: TeamGame5v5Row[] = [];
	for (const [team, rows] of Object.entries(teamGames)) {
		const sourceFetchId = sourceFetchIdForTeam(team);
		for (const game of rows) {
			out.push({
				team,
				gameId: gameIdNumber(game.game_id),
				gameDate: game.date,
				season: game.raw.season ?? null,
				iceTimeSeconds: game.seconds,
				xGoalsFor: metric(game.raw.xGoalsFor),
				xGoalsAgainst: metric(game.raw.xGoalsAgainst),
				shotAttemptsFor: metric(game.raw.shotAttemptsFor),
				shotAttemptsAgainst: metric(game.raw.shotAttemptsAgainst),
				unblockedShotAttemptsFor: metric(game.raw.unblockedShotAttemptsFor),
				unblockedShotAttemptsAgainst: metric(game.raw.unblockedShotAttemptsAgainst),
				highDangerShotsFor: metric(game.raw.highDangerShotsFor),
				highDangerShotsAgainst: metric(game.raw.highDangerShotsAgainst),
				sourceFetchId,
			});
		}
	}
	return out;
}

/**
 * Official boxscore → team totals + per-player usage. `reconciled` is the
 * rolling-pressure verification (final regular-season game whose skater SOG
 * sum equals official team SOG). Usage rows are kept for final games only:
 * in-progress numbers are partial, and missing is never zero. A dressed backup
 * goalie who never entered the game has no usage.
 */
export function boxscoreRows(
	payload: unknown,
	sourceFetchId: number | null,
): { game: TeamBoxscoreRow; usage: BoxscoreUsageRow[] } | null {
	const parsed = NhlBoxscoreSchema.safeParse(payload);
	if (!parsed.success) return null;
	const box = parsed.data;
	const state = String(box.gameState ?? "").toUpperCase();
	const awayTeam = canonical(abbrevText(box.awayTeam?.abbrev));
	const homeTeam = canonical(abbrevText(box.homeTeam?.abbrev));
	if (!state || !awayTeam || !homeTeam) return null;
	const verified = verifiedGameBoxscore(box, box.id);
	const game: TeamBoxscoreRow = {
		gameId: box.id,
		gameDate: isIsoDay(box.gameDate) ? box.gameDate : null,
		gameType: count(box.gameType),
		state,
		awayTeam,
		homeTeam,
		awaySog: count(box.awayTeam?.sog),
		homeSog: count(box.homeTeam?.sog),
		reconciled: verified !== null,
		totals: verified ?? null,
		sourceFetchId,
	};
	const usage: BoxscoreUsageRow[] = [];
	if (isFinalState(state)) {
		const sides = [
			[awayTeam, box.playerByGameStats?.awayTeam],
			[homeTeam, box.playerByGameStats?.homeTeam],
		] as const;
		for (const [team, side] of sides) {
			for (const [position, skaters] of [
				["F", side?.forwards],
				["D", side?.defense],
				["G", side?.goalies],
			] as const) {
				for (const skater of (skaters ?? []) as readonly Record<string, unknown>[]) {
					const playerId = skater.playerId;
					const name = abbrevText(skater.name).trim();
					if (typeof playerId !== "number" || !Number.isInteger(playerId) || !name) continue;
					const minutes = toiMinutes(skater.toi);
					if (position === "G" && minutes === 0) continue;
					usage.push({
						gameId: box.id,
						nhlPlayerId: playerId,
						team,
						name,
						position,
						sweaterNumber: count(skater.sweaterNumber),
						toiMinutes: minutes,
						shifts: count(skater.shifts),
						shots: count(skater.sog),
						blocks: count(skater.blockedShots),
						goals: count(skater.goals),
						sourceFetchId,
					});
				}
			}
		}
	}
	return { game, usage };
}

export const SITUATIONS: Readonly<Record<string, true>> = { "5on5": true, "5on4": true };
const SKATER_CSV_TEAM = /\/skaters\/([A-Z]{2,3})\.csv$/;

/** MoneyPuck team skater CSV → 5on5/5on4 seconds per (game, player). Unparseable tables yield no rows. */
export function situationalRows(url: string, body: Uint8Array, sourceFetchId: number | null): SituationalToiRow[] {
	const team = SKATER_CSV_TEAM.exec(url)?.[1];
	if (!team) return [];
	let table: CsvRow[];
	try {
		table = readCsvBytes(body);
	} catch {
		return [];
	}
	const out: SituationalToiRow[] = [];
	for (const row of table) {
		const situation = row.situation;
		const gameId = row.gameId ?? "";
		const playerId = row.playerId ?? "";
		if (!situation || !SITUATIONS[situation] || !/^\d+$/.test(gameId) || !/^\d+$/.test(playerId)) continue;
		if (row.playerTeam !== undefined && row.playerTeam !== team) continue;
		const seconds = metric(row.icetime);
		if (seconds === null || seconds < 0 || seconds > 4000) continue;
		out.push({
			gameId: gameIdNumber(gameId),
			nhlPlayerId: Number(playerId),
			team,
			situation,
			seconds,
			sourceFetchId,
		});
	}
	return out;
}

/** Official regular-season games for the Eastern day, with venue from the same scoreboard. */
export function gameRows(
	scoreboard: unknown,
	day: string,
	lastSeenAt: string,
	sourceFetchId: number | null,
): GameRow[] {
	const official = officialGames(scoreboard, day);
	const parsed = NhlScoreSchema.safeParse(scoreboard);
	const venues = new Map<string, string>();
	if (parsed.success) {
		for (const raw of parsed.data.games) {
			const venue = typeof raw.venue === "string" ? raw.venue : raw.venue?.default;
			if (raw.id !== undefined && venue) venues.set(String(raw.id), venue);
		}
	}
	return official
		.filter((g) => KNOWN_TEAMS.has(g.away) && KNOWN_TEAMS.has(g.home))
		.map((g) => ({
			id: Number(g.id),
			slateDay: day,
			startUtc: g.start_utc,
			awayTeam: g.away,
			homeTeam: g.home,
			state: g.game_state,
			venue: venues.get(g.id) ?? null,
			lastSeenAt,
			sourceFetchId,
		}));
}

export function rosterRows(
	day: string,
	teamRosters: Readonly<Record<string, OfficialRoster>>,
	retrievedAt: string,
): RosterRow[] {
	return Object.entries(teamRosters)
		.filter(([team]) => team.length === 3)
		.map(([team, roster]) => ({
			slateDay: day,
			team,
			retrievedAt,
			lastGameId: typeof roster.last_game_id === "number" ? roster.last_game_id : null,
			lastGameDate: roster.last_game_date ?? null,
			fetchError: roster.fetch_error ?? null,
			lastGameFetchError: roster.last_game_fetch_error ?? null,
			payload: roster,
		}));
}

export const SPECIAL_TEAM_UNITS = ["PP1", "PP2", "PK1", "PK2"] as const;

interface UnitEvidence {
	scope?: string;
	observed_date?: string;
	source_url?: string;
}
type ObservedUnit = readonly [unit: string, players: readonly string[], evidence: UnitEvidence];

/**
 * One row per observed unit (L1-L4, D1-D3, PP1, PP2, PK1, PK2). Empty units
 * (not observed/verified) are skipped; never filled in.
 */
export function lineupRows(day: string, profiles: LineupProfiles, recordedAt: string): LineupRow[] {
	const out: LineupRow[] = [];
	for (const [team, entry] of Object.entries(profiles.teams)) {
		if (team.length !== 3) continue;
		const lineup: UnitEvidence = entry.lineup_evidence;
		const special: UnitEvidence = entry.special_teams_evidence ?? lineup;
		const units: ObservedUnit[] = [
			...(entry.forwards ?? []).map((players, i): ObservedUnit => [`L${i + 1}`, players, lineup]),
			...(entry.defense ?? []).map((players, i): ObservedUnit => [`D${i + 1}`, players, lineup]),
			...(entry.special_teams ?? [])
				.slice(0, SPECIAL_TEAM_UNITS.length)
				.map((players, i): ObservedUnit => [SPECIAL_TEAM_UNITS[i], players, special]),
		];
		for (const [unit, players, evidence] of units) {
			if (!players.length || !evidence?.scope || !evidence.observed_date || !evidence.source_url) continue;
			out.push({
				slateDay: day,
				team,
				unit,
				players: [...players],
				observedDate: evidence.observed_date,
				scope: evidence.scope,
				sourceUrl: evidence.source_url,
				recordedAt,
			});
		}
	}
	return out;
}

// ---------------------------------------------------------------- writers

const MAX_PARAMS = 60_000;

/**
 * Batched idempotent insert. Rows are de-duplicated by primary key (last wins,
 * since Postgres rejects two conflicting rows in one statement); conflicts
 * update every non-key column, or are skipped with `mode: "nothing"`.
 */
export async function upsertRows<T extends PgTable>(
	db: Db,
	table: T,
	rows: readonly T["$inferInsert"][],
	target: PgColumn[],
	mode: "update" | "nothing" = "update",
): Promise<number> {
	if (!rows.length) return 0;
	const columns = getTableColumns(table) as Record<string, PgColumn>;
	const keyProps = Object.entries(columns)
		.filter(([, column]) => target.includes(column))
		.map(([prop]) => prop);
	const unique = new Map<string, T["$inferInsert"]>();
	for (const row of rows) {
		const record = row as Record<string, unknown>;
		unique.set(JSON.stringify(keyProps.map((prop) => record[prop])), row);
	}
	const set: Record<string, SQL> = {};
	for (const [prop, column] of Object.entries(columns)) {
		if (!target.includes(column)) set[prop] = sql.raw(`excluded."${column.name}"`);
	}
	const values = [...unique.values()];
	const batch = Math.max(1, Math.floor(MAX_PARAMS / Object.keys(columns).length));
	for (let start = 0; start < values.length; start += batch) {
		const chunk = values.slice(start, start + batch);
		const insert = db.insert(table).values(chunk as PgInsertValue<T>[]);
		if (mode === "nothing" || !Object.keys(set).length) await insert.onConflictDoNothing({ target });
		else await insert.onConflictDoUpdate({ target, set });
	}
	return values.length;
}

export interface SnapshotRecords {
	skaters: readonly SkaterGame[];
	goalieRows: readonly CsvRow[];
	teamGames: Readonly<Record<string, readonly TeamGameLike[]>>;
	skaterSource: { url: string; release_date: string };
	goalieSource: { url: string; release_date: string };
}

/** Skater/goalie logs and team 5v5 rows from `buildSnapshot` records. */
export async function persistSnapshotRecords(
	db: Db,
	records: SnapshotRecords,
	options: { season: string; teamSourceUrl: (team: string) => string | null; fetchIds: ReadonlyMap<string, number> },
): Promise<{ skaterLogs: number; goalieLogs: number; teamGames: number }> {
	const { fetchIds } = options;
	const skaterLogs = await upsertRows(
		db,
		skaterGameLogs,
		skaterLogRows(
			records.skaters,
			options.season,
			records.skaterSource.release_date,
			fetchIds.get(records.skaterSource.url) ?? null,
		),
		[skaterGameLogs.sourcePlayerId, skaterGameLogs.gameDate, skaterGameLogs.team],
	);
	const goalieLogs = await upsertRows(
		db,
		goalieGameLogs,
		goalieLogRows(
			records.goalieRows,
			records.goalieSource.release_date,
			fetchIds.get(records.goalieSource.url) ?? null,
		),
		[goalieGameLogs.sourcePlayerId, goalieGameLogs.gameDate, goalieGameLogs.team],
	);
	const teamGames = await upsertRows(
		db,
		teamGame5v5,
		teamGameRows(records.teamGames, (team) => {
			const url = options.teamSourceUrl(team);
			return url ? (fetchIds.get(url) ?? null) : null;
		}),
		[teamGame5v5.team, teamGame5v5.gameId],
	);
	return { skaterLogs, goalieLogs, teamGames };
}

/** Every captured `nhl_boxscore` body → team_boxscore_games + player_boxscore_usage. */
export async function persistCapturedBoxscores(
	db: Db,
	recorder: FetchRecorder,
	fetchIds: ReadonlyMap<string, number>,
): Promise<{ boxscores: number; usage: number }> {
	const gameRowsOut: TeamBoxscoreRow[] = [];
	const usage: BoxscoreUsageRow[] = [];
	for (const { url, body } of recorder.bodiesOf("nhl_boxscore")) {
		let payload: unknown;
		try {
			payload = JSON.parse(decodeText(body, url));
		} catch {
			continue;
		}
		const mapped = boxscoreRows(payload, fetchIds.get(url) ?? null);
		if (!mapped) continue;
		gameRowsOut.push(mapped.game);
		usage.push(...mapped.usage);
	}
	const boxscores = await upsertRows(db, teamBoxscoreGames, gameRowsOut, [teamBoxscoreGames.gameId]);
	const usageCount = await upsertRows(db, playerBoxscoreUsage, usage, [
		playerBoxscoreUsage.gameId,
		playerBoxscoreUsage.nhlPlayerId,
	]);
	return { boxscores, usage: usageCount };
}

export interface PlayerIdentityCounts {
	mapped: number;
	unmatched: number;
	without_boxscore: number;
}

/**
 * Rebuilds `player_identity` from every stored game log and boxscore, so a
 * mapping that later games contradict disappears. Unmatched players get no row.
 */
export async function refreshPlayerIdentity(db: Db, log: (line: string) => void): Promise<PlayerIdentityCounts> {
	return db.transaction(async (tx) => {
		await tx.execute(sql`LOCK TABLE ${playerIdentity} IN EXCLUSIVE MODE`);
		const skaters = await tx
			.select({
				source_player_id: skaterGameLogs.sourcePlayerId,
				date: skaterGameLogs.gameDate,
				team: skaterGameLogs.team,
				name: skaterGameLogs.player,
				position: skaterGameLogs.position,
			})
			.from(skaterGameLogs);
		const goalies = await tx
			.select({
				source_player_id: goalieGameLogs.sourcePlayerId,
				date: goalieGameLogs.gameDate,
				team: goalieGameLogs.team,
				name: sql<string>`coalesce(${goalieGameLogs.player}, '')`,
				position: sql<string>`'G'`,
			})
			.from(goalieGameLogs);
		const official = await tx
			.select({
				nhl_player_id: playerBoxscoreUsage.nhlPlayerId,
				date: sql<string>`${teamBoxscoreGames.gameDate}`,
				team: playerBoxscoreUsage.team,
				name: playerBoxscoreUsage.name,
				position: playerBoxscoreUsage.position,
			})
			.from(playerBoxscoreUsage)
			.innerJoin(teamBoxscoreGames, eq(teamBoxscoreGames.gameId, playerBoxscoreUsage.gameId))
			.where(isNotNull(teamBoxscoreGames.gameDate));

		const { matches, unmatched, without_boxscore } = matchPlayerIdentities([...skaters, ...goalies], official);
		await tx.delete(playerIdentity);
		const mapped = await upsertRows(
			tx,
			playerIdentity,
			matches.map((m) => ({
				sourcePlayerId: m.source_player_id,
				nhlPlayerId: m.nhl_player_id,
				matchedGames: m.matched_games,
			})),
			[playerIdentity.sourcePlayerId],
		);
		if (unmatched.length) {
			log(`Player identity: unmatched ${unmatched.map((u) => `${u.name} (${u.source_player_id})`).join(", ")}`);
		}
		return { mapped, unmatched: unmatched.length, without_boxscore };
	});
}

/**
 * `refreshPlayerIdentity` for the CLIs: a failure is logged and reported, never
 * thrown, because a failed snapshot step would skip that day's pregame freeze.
 * The refresh is one transaction, so the previous map stays in place.
 */
export async function playerIdentityOutcome(
	db: Db,
	log: (line: string) => void,
): Promise<PlayerIdentityCounts | { status: "unavailable"; error: string }> {
	try {
		return await refreshPlayerIdentity(db, log);
	} catch (error) {
		// Drizzle wraps the database's own message in `cause`.
		const reason = typedErrorText(error instanceof Error && error.cause ? error.cause : error, 500);
		log(`Player identity: refresh failed, keeping the previous map: ${reason}`);
		return { status: "unavailable", error: reason };
	}
}

/** Every captured `moneypuck_skater_csv` body → player_situational_toi (5on5/5on4 only). */
export async function persistCapturedSituational(
	db: Db,
	recorder: FetchRecorder,
	fetchIds: ReadonlyMap<string, number>,
): Promise<number> {
	const rows = recorder
		.bodiesOf("moneypuck_skater_csv")
		.flatMap(({ url, body }) => situationalRows(url, body, fetchIds.get(url) ?? null));
	return upsertRows(db, playerSituationalToi, rows, [
		playerSituationalToi.gameId,
		playerSituationalToi.nhlPlayerId,
		playerSituationalToi.situation,
	]);
}

export async function persistGames(
	db: Db,
	scoreboard: unknown,
	day: string,
	lastSeenAt: string,
	sourceFetchId: number | null,
): Promise<number> {
	return upsertRows(db, games, gameRows(scoreboard, day, lastSeenAt, sourceFetchId), [games.id]);
}

export async function persistRosters(
	db: Db,
	day: string,
	teamRosters: Readonly<Record<string, OfficialRoster>>,
	retrievedAt: string,
): Promise<number> {
	return upsertRows(db, rosters, rosterRows(day, teamRosters, retrievedAt), [rosters.slateDay, rosters.team]);
}

export async function persistLineups(
	db: Db,
	day: string,
	profiles: LineupProfiles,
	recordedAt: string,
): Promise<number> {
	return upsertRows(db, lineupObservations, lineupRows(day, profiles, recordedAt), [
		lineupObservations.slateDay,
		lineupObservations.team,
		lineupObservations.unit,
	]);
}
