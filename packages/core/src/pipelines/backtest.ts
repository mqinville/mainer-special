/**
 * Prospective audit orchestration (port of src/backtest.py `main`): freeze
 * today's first pregame shortlist, verify earlier archived games against
 * official boxscores, and settle them against the re-fetched skater log.
 */
import { backtestReport, freeze } from "../backtest.ts";
import { readCsvBytes } from "../csv.ts";
import { errorText, isSourceOrValueError } from "../errors.ts";
import { fetchJson, type PipelineContext } from "../fetcher.ts";
import { sortBy } from "../py.ts";
import { boxscoreUrl } from "../rolling-pressure.ts";
import {
	type BacktestReport,
	type CollectorSnapshot,
	isFinalState,
	type MatchupFeed,
	type PregameArchive,
	type SettledEntry,
} from "../schemas/derived.ts";
import { type CsvRow, NhlBoxscoreSchema } from "../schemas/sources.ts";

export interface BacktestInput {
	feed: MatchupFeed;
	snapshot: CollectorSnapshot;
	/** Every stored pregame archive (any day). */
	archives: readonly PregameArchive[];
	/** `verified_final_game_ids` of the previous mainer-backtest-v1 report ([] when none). */
	priorVerifiedFinalIds: readonly string[];
}

export interface BacktestRun {
	created: PregameArchive | null;
	archives: PregameArchive[];
	report: BacktestReport;
	results: SettledEntry[];
	verifiedFinalIds: string[];
}

export async function runBacktest(ctx: PipelineContext, input: BacktestInput): Promise<BacktestRun> {
	const { feed, snapshot } = input;
	const today = feed.slate_date_eastern;
	const existing = input.archives.find((a) => a.slate_date_eastern === today) ?? null;
	const { archive, created } = freeze(feed, existing);
	const archives = sortBy(created && archive ? [...input.archives, archive] : input.archives, (a) => [
		a.slate_date_eastern,
	]);
	const pastIds = new Set(
		archives.filter((a) => a.slate_date_eastern < today).flatMap((a) => a.candidates.map((x) => String(x.game_id))),
	);
	// A game already verified as final can be safely reused forever.
	const finalGames = new Set(input.priorVerifiedFinalIds.filter((id) => pastIds.has(id)));
	for (const gid of [...pastIds].filter((id) => !finalGames.has(id)).sort()) {
		try {
			const game = await fetchJson(ctx, boxscoreUrl(gid), "nhl_boxscore", NhlBoxscoreSchema);
			if (isFinalState(game.gameState) && String(game.id) === gid) finalGames.add(gid);
		} catch (error) {
			if (!isSourceOrValueError(error)) throw error;
		}
	}
	let rows: CsvRow[] = [];
	if (pastIds.size) {
		try {
			// Prefer the current verified source location. Never read only the L10
			// snapshot, because past outcomes would eventually fall out of it.
			const info = snapshot.audit.skater_source;
			rows = readCsvBytes(await ctx.fetch(info.url, "fanduel_skaters_csv"));
		} catch (error) {
			ctx.log?.(`Historical skater source unavailable: ${errorText(error, 130)}`);
		}
	}
	const { report, results } = backtestReport(archives, rows, finalGames, today);
	const verifiedFinalIds = [...finalGames].sort();
	report.source_as_of = snapshot.as_of ?? null;
	report.final_games_verified = finalGames.size;
	report.verified_final_game_ids = verifiedFinalIds;
	ctx.log?.(
		JSON.stringify({
			new_archive: created ? `pregame_archive/${today}.json` : null,
			archive_days: archives.length,
			resolved: report.summary.resolved,
			pending: report.summary.pending,
			unverified: report.summary.unverified,
		}),
	);
	return { created: created ? archive : null, archives, report, results, verifiedFinalIds };
}
