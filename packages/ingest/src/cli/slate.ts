/**
 * Pipeline B (legacy `scripts.collect_hobby_slate`): the full Eastern-day
 * official slate with prior-day research cutoffs, rosters, observed lineups,
 * team assets and the curated coaching library, assembled into the hobby briefing.
 *   bun run ingest:slate [--day YYYY-MM-DD] [--replay <fixtureDir>] [--coaching-library <path>]
 * Optional-step failures never abort (they are recorded in the documents).
 */
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { SCORE_URL } from "@mainer/core/official-slate";
import { buildHobbySlate } from "@mainer/core/pipelines/hobby";
import { snapshotGate } from "@mainer/core/pipelines/snapshot";
import { type CoachingLibrary, CoachingLibrarySchema } from "@mainer/core/schemas/derived";
import { assertIsoDay, slateDay } from "@mainer/core/time";
import { saveCollectorSnapshot, saveHobbyBriefing, saveMatchupResearch, upsertCoachingLibrary } from "@mainer/db/repo";
import { liveContext, loadEnv, replayIngestContext } from "../context.ts";
import {
	persistCapturedBoxscores,
	persistCapturedSituational,
	persistGames,
	persistLineups,
	persistRosters,
} from "../persist.ts";
import { executeRun, promotionOutcome, type RunHandle, type RunOutcome } from "../run.ts";

const DEFAULT_COACHING_LIBRARY = "data/verified_coaching_library.json";

/** The hand-curated repo file stays the source of truth; replay defaults to the fixture's recorded copy. */
function coachingLibraryPath(explicit: string | undefined, replayDir: string | undefined): string {
	if (explicit) return explicit;
	if (replayDir) {
		const recorded = join(replayDir, "inputs", "data", "verified_coaching_library.json");
		if (existsSync(recorded)) return recorded;
	}
	return DEFAULT_COACHING_LIBRARY;
}

function readCoachingLibrary(path: string): CoachingLibrary {
	const parsed = CoachingLibrarySchema.safeParse(JSON.parse(readFileSync(path, "utf8")));
	if (!parsed.success) {
		throw new Error(
			`Invalid coaching library ${path}: ${parsed.error.issues
				.slice(0, 3)
				.map((i) => `${i.path.join(".")}: ${i.message}`)
				.join("; ")}`,
		);
	}
	return parsed.data;
}

async function slateRun(run: RunHandle, day: string, coachingLibrary: CoachingLibrary): Promise<RunOutcome> {
	const { db, runId, ingest, summary } = run;
	const { ctx } = ingest;
	const log = ctx.log ?? console.error;
	const now = ctx.now().toISOString();

	const coaching = await upsertCoachingLibrary(db, coachingLibrary);
	summary.coaching_reviews_saved = coaching.saved;
	if (coaching.skipped.length) log(`Coaching library: skipped ${coaching.skipped.length} incomplete record(s)`);

	const result = await buildHobbySlate(ctx, { day, coachingLibrary });
	const { briefing } = result;
	Object.assign(summary, {
		slate_date: briefing.slate_date_eastern,
		games: briefing.briefing.games_upcoming,
		quality: briefing.quality,
	});

	const ids = await run.flushFetches();
	summary.games_saved = await persistGames(db, result.scoreboard, day, now, ids.get(`${SCORE_URL}/${day}`) ?? null);
	if (result.snapshot) {
		await saveCollectorSnapshot(db, runId, result.snapshot, snapshotGate(result.snapshot));
		summary.snapshot_as_of = result.snapshot.as_of;
	}
	if (result.research) {
		await saveMatchupResearch(db, runId, result.research, "full_slate", { promote: false });
		summary.research_games = result.research.games.length;
	}
	if (result.rosters) summary.rosters = await persistRosters(db, day, result.rosters, now);
	if (result.lineups) summary.lineup_units = await persistLineups(db, day, result.lineups, now);
	if (result.lineupAudit) {
		summary.lineup_teams_verified = result.lineupAudit.verified_teams.length;
		summary.lineup_teams_missing = result.lineupAudit.missing_teams.length;
	}
	summary.boxscores = await persistCapturedBoxscores(db, ingest.recorder, ids);
	summary.situational_rows = await persistCapturedSituational(db, ingest.recorder, ids);

	const promotion = await promotionOutcome(() => saveHobbyBriefing(db, runId, briefing), log);
	summary.briefing_promoted = promotion.promoted;
	return { status: promotion.promoted ? "succeeded" : "partial" };
}

try {
	const { values } = parseArgs({
		options: {
			day: { type: "string" },
			replay: { type: "string" },
			"coaching-library": { type: "string" },
		},
		strict: true,
	});

	const env = loadEnv();
	const ingest = values.replay ? replayIngestContext(values.replay) : liveContext({ githubToken: env.GITHUB_TOKEN });
	const day = values.day ? assertIsoDay(values.day) : slateDay(ingest.ctx.now());
	const libraryPath = coachingLibraryPath(values["coaching-library"], values.replay);
	const coachingLibrary = readCoachingLibrary(libraryPath);
	process.exitCode = await executeRun({
		kind: "slate",
		slateDay: day,
		args: { day, replay: values.replay ?? null, coaching_library: libraryPath },
		databaseUrl: env.DATABASE_URL,
		ingest,
		body: (run) => slateRun(run, day, coachingLibrary),
	});
} catch (error) {
	console.error(error instanceof Error ? error.message : String(error));
	process.exitCode = 1;
}
