/**
 * Zod schemas for every external payload. They validate the structural
 * minimum the pipeline reads and keep unknown fields (loose objects), so the
 * parsers retain the legacy fail-closed semantics for missing values.
 */
import { z } from "zod";

const loose = z.looseObject;
const abbrev = z.union([z.string(), loose({ default: z.string() })]);
const localized = z.union([z.string(), loose({ default: z.string().optional() })]);

/** GitHub contents API directory listing (fanduel-player-data/NHL/csv). */
export const GithubContentsEntrySchema = loose({
	name: z.string(),
	sha: z.string(),
	download_url: z.string().nullable().optional(),
	type: z.string().optional(),
});
export const GithubContentsListingSchema = z.array(GithubContentsEntrySchema);
export type GithubContentsEntry = z.infer<typeof GithubContentsEntrySchema>;

/** CSV row: every value is a string (csv.DictReader semantics). Missing cells are undefined. */
export const CsvRowSchema = z.record(z.string(), z.string().optional());
export type CsvRow = Record<string, string | undefined>;

/** fanduel-player-data skater game log row (required columns only). */
export const FanduelSkaterRowSchema = loose({
	Date: z.string(),
	Player: z.string(),
	ID: z.string(),
	Team: z.string(),
	Opp: z.string(),
	Season: z.string(),
	Assists: z.string(),
	"Blocked Shots": z.string(),
	Goals: z.string(),
	Shots: z.string(),
	Pos: z.string().optional(),
});

/** fanduel-player-data goalie game log row (passed through as-is). */
export const FanduelGoalieRowSchema = loose({ Date: z.string().optional() });

/** MoneyPuck teamGameByGame row. */
export const MoneyPuckTeamRowSchema = loose({
	gameId: z.string(),
	gameDate: z.string(),
	situation: z.string().optional(),
	season: z.string().optional(),
	position: z.string().optional(),
});

/** MoneyPuck teamPlayerGameByGame skater row. */
export const MoneyPuckSkaterRowSchema = loose({
	playerId: z.string(),
	gameId: z.string(),
	situation: z.string(),
	icetime: z.string(),
	playerTeam: z.string().optional(),
});

const scoreTeam = loose({ abbrev: abbrev.optional(), score: z.number().optional(), sog: z.number().optional() });

/** api-web.nhle.com/v1/score/{day}. `games` must be an array of objects; odds fields are ignored. */
export const NhlScoreGameSchema = loose({
	id: z.number().optional(),
	gameType: z.union([z.number(), z.string()]).optional(),
	gameState: z.string().optional(),
	startTimeUTC: z.string().optional(),
	awayTeam: scoreTeam.optional(),
	homeTeam: scoreTeam.optional(),
	venue: z
		.union([loose({ default: z.string().optional() }), z.string()])
		.nullable()
		.optional(),
});
export const NhlScoreSchema = loose({ games: z.array(NhlScoreGameSchema) });
export type NhlScore = z.infer<typeof NhlScoreSchema>;
export type NhlScoreGame = z.infer<typeof NhlScoreGameSchema>;

/** api-web.nhle.com/v1/club-schedule-season/{team}/{season}. */
export const NhlClubScheduleGameSchema = loose({
	id: z.number().optional(),
	gameType: z.number().optional(),
	gameState: z.string().optional(),
	gameDate: z.string().optional(),
	awayTeam: scoreTeam.optional(),
	homeTeam: scoreTeam.optional(),
	gameOutcome: loose({ lastPeriodType: z.string().optional() }).nullable().optional(),
});
export const NhlClubScheduleSchema = loose({ games: z.array(NhlClubScheduleGameSchema) });
export type NhlClubSchedule = z.infer<typeof NhlClubScheduleSchema>;

const boxSkater = loose({
	playerId: z.number().optional(),
	sweaterNumber: z.number().optional(),
	name: localized.optional(),
	position: z.string().optional(),
	toi: z.string().optional(),
	shifts: z.number().optional(),
	sog: z.number().optional(),
	goals: z.number().optional(),
	blockedShots: z.number().optional(),
});
const boxSide = loose({
	forwards: z.array(boxSkater).optional(),
	defense: z.array(boxSkater).optional(),
	goalies: z.array(loose({})).optional(),
});

/** api-web.nhle.com/v1/gamecenter/{id}/boxscore. */
export const NhlBoxscoreSchema = loose({
	id: z.number(),
	gameType: z.number().optional(),
	gameState: z.string().optional(),
	gameDate: z.string().optional(),
	awayTeam: scoreTeam.optional(),
	homeTeam: scoreTeam.optional(),
	playerByGameStats: loose({ awayTeam: boxSide.optional(), homeTeam: boxSide.optional() }).optional(),
});
export type NhlBoxscore = z.infer<typeof NhlBoxscoreSchema>;

const rosterPlayer = loose({
	id: z.number().optional(),
	sweaterNumber: z.number().optional(),
	firstName: localized.optional(),
	lastName: localized.optional(),
	positionCode: z.string().optional(),
});

/** api-web.nhle.com/v1/roster/{team}/current. */
export const NhlRosterSchema = loose({
	forwards: z.array(rosterPlayer),
	defensemen: z.array(rosterPlayer),
	goalies: z.array(rosterPlayer).optional(),
});
export type NhlRoster = z.infer<typeof NhlRosterSchema>;

/** daily.hockey HTML and NHL logo SVG are validated as non-empty text bodies. */
export const HtmlPageSchema = z.string().min(1);
export const SvgArtworkSchema = z.string().min(1);
