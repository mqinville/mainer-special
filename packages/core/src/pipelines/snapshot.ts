/** Port of `src.collect.build` + the publish gate in `src.collect.main`. */
import {
	CSV_LIST,
	discover,
	isSourceOrValueError,
	MONEY_ROOT,
	parseSkaters,
	parseTeamGames,
	playerWindows,
	seasonLabel,
	TEAMS,
	type TeamGameRow,
	teamWindow,
} from "../collect.ts";
import { readCsvBytes } from "../csv.ts";
import { errorText } from "../errors.ts";
import { fetchJson, type PipelineContext } from "../fetcher.ts";
import {
	COLLECTOR_SCHEMA,
	type CollectorAudit,
	type CollectorSnapshot,
	type ReleaseSource,
	type SkaterGame,
	type TeamSnapshot,
} from "../schemas/derived.ts";
import { type CsvRow, GithubContentsListingSchema } from "../schemas/sources.ts";
import { utcIso } from "../time.ts";

/** MoneyPuck throttles bursts: pace the 32 team downloads. */
export const MONEYPUCK_PAUSE_MS = 1150;

export interface SnapshotRecords {
	skaters: SkaterGame[];
	goalieRows: CsvRow[];
	teamGames: Record<string, TeamGameRow[]>;
	skaterSource: ReleaseSource;
	goalieSource: ReleaseSource;
}

export async function buildSnapshot(
	ctx: PipelineContext,
	{ season, asOf, moneyRoot = MONEY_ROOT }: { season: string; asOf: string; moneyRoot?: string },
): Promise<{ snapshot: CollectorSnapshot; records: SnapshotRecords }> {
	const now = utcIso(ctx.now());
	const label = seasonLabel(season);
	const listing = await fetchJson(ctx, CSV_LIST, "github_contents", GithubContentsListingSchema);
	const skInfo = discover(listing, "NHL_skaters", label);
	const goalInfo = discover(listing, "NHL_goalies", label);
	ctx.annotate?.(skInfo.url, { releaseDate: skInfo.release_date });
	ctx.annotate?.(goalInfo.url, { releaseDate: goalInfo.release_date });
	const skaters = parseSkaters(readCsvBytes(await ctx.fetch(skInfo.url, "fanduel_skaters_csv")), label, asOf);
	const goalieRows = readCsvBytes(await ctx.fetch(goalInfo.url, "fanduel_goalies_csv")).filter(
		(r) => (r.Date ?? "") <= asOf,
	);
	const audit: CollectorAudit = {
		generated_at_utc: now,
		as_of: asOf,
		skater_source: skInfo,
		goalie_source: goalInfo,
		skater_rows: skaters.length,
		goalie_rows: goalieRows.length,
		team_5v5_sources: {},
		warnings: [],
	};
	const teams: Record<string, TeamSnapshot> = {};
	const teamGames: Record<string, TeamGameRow[]> = {};
	for (const [index, team] of TEAMS.entries()) {
		if (index) await ctx.sleep(MONEYPUCK_PAUSE_MS);
		const url = `${moneyRoot}/${season}/regular/${team}.csv`;
		try {
			const games = parseTeamGames(readCsvBytes(await ctx.fetch(url, "moneypuck_team_csv")), team, season, asOf);
			const lastDate = games[games.length - 1].date;
			teams[team] = {
				l5: teamWindow(games, 5),
				l10: teamWindow(games, 10),
				available_games: games.length,
				last_date: lastDate,
			};
			audit.team_5v5_sources[team] = { status: "ok", url, games: games.length, last_date: lastDate };
			teamGames[team] = games;
			ctx.annotate?.(url, { latestGameDate: lastDate });
		} catch (error) {
			if (!isSourceOrValueError(error)) throw error;
			teams[team] = { l5: null, l10: null, available_games: 0, last_date: null };
			audit.team_5v5_sources[team] = { status: "missing", url, error: errorText(error, 240) };
			audit.warnings.push(`${team} MoneyPuck unavailable: ${errorText(error, 120)}`);
		}
	}
	const latestSkaterDate = skaters.reduce((m, r) => (r.date > m ? r.date : m), "");
	if (latestSkaterDate) ctx.annotate?.(skInfo.url, { latestGameDate: latestSkaterDate });
	const snapshot: CollectorSnapshot = {
		schema_version: COLLECTOR_SCHEMA,
		season: label,
		as_of: asOf,
		audit,
		players: playerWindows(skaters),
		teams,
		goalie_rows: goalieRows,
	};
	return {
		snapshot,
		records: { skaters, goalieRows, teamGames, skaterSource: skInfo, goalieSource: goalInfo },
	};
}

/** The failure checks at the end of `src.collect.main`. */
export function snapshotGate(snapshot: CollectorSnapshot): {
	publishable: boolean;
	moneyTeamsOk: number;
	playerCount: number;
	failures: string[];
} {
	const moneyTeamsOk = Object.values(snapshot.audit.team_5v5_sources).filter((s) => s.status === "ok").length;
	const playerCount = snapshot.players.length;
	const failures: string[] = [];
	if (playerCount < 100) failures.push("Unusually few players; fail pipeline");
	if (moneyTeamsOk < 28) failures.push("Insufficient MoneyPuck team coverage (<28/32); do not publish");
	return { publishable: !failures.length, moneyTeamsOk, playerCount, failures };
}
