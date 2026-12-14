/**
 * Port of src/team_assets.py. Official NHL completed-game L10 results and
 * bundled official team logo artwork (embedded as data URIs).
 * Historical form is based on team schedules, not player appearance counts.
 */
import { canonical, isSourceOrValueError, pyStr } from "./collect.ts";
import { errorText, ValueError } from "./errors.ts";
import { fetchJson, type PipelineContext } from "./fetcher.ts";
import { compareKeys } from "./py.ts";
import { type FormGame, isFinalState, type TeamAssets } from "./schemas/derived.ts";
import { type NhlClubSchedule, NhlClubScheduleSchema } from "./schemas/sources.ts";

export const NHL_CLUB = "https://api-web.nhle.com/v1/club-schedule-season";
export const LOGO_ROOT = "https://assets.nhle.com/logos/nhl/svg";

type ScheduleTeam = NonNullable<NhlClubSchedule["games"][number]["homeTeam"]>;

const abbrevOf = (side: ScheduleTeam) => {
	const abbrev = side.abbrev ?? "";
	if (typeof abbrev !== "string") throw new TypeError("'dict' object has no attribute 'strip'");
	return canonical(abbrev);
};

export function parseLastTen(payload: Partial<NhlClubSchedule>, team: string, day: string): FormGame[] | null {
	const games = payload.games;
	if (!Array.isArray(games)) throw new ValueError(`Missing NHL team schedule games for ${team}`);
	const completed: FormGame[] = [];
	for (const g of games) {
		if (g.gameType !== 2 || !isFinalState(String(g.gameState ?? "").toUpperCase())) continue;
		const when = g.gameDate;
		// A slate-day game cannot enter its own pregame L10 even if already completed.
		if (typeof when !== "string" || when >= day) continue;
		const home = abbrevOf(g.homeTeam ?? {});
		const away = abbrevOf(g.awayTeam ?? {});
		if (team !== home && team !== away) continue;
		const own = (team === home ? g.homeTeam : g.awayTeam) as ScheduleTeam;
		const opp = (team === home ? g.awayTeam : g.homeTeam) as ScheduleTeam;
		const a = own.score;
		const b = opp.score;
		if (!Number.isInteger(a) || !Number.isInteger(b) || a === b) {
			throw new ValueError(`Missing final scores for ${team} ${pyStr(g.id)}`);
		}
		const outcome = g.gameOutcome;
		const period = typeof outcome === "object" && outcome !== null ? outcome.lastPeriodType : undefined;
		if (period !== "REG" && period !== "OT" && period !== "SO") {
			throw new ValueError(`Missing verified final-period type for ${team} ${pyStr(g.id)}`);
		}
		const result = (a as number) > (b as number) ? "W" : period === "OT" || period === "SO" ? "OTL" : "L";
		completed.push({
			game_id: pyStr(g.id),
			date: when,
			opponent: abbrevOf(opp),
			result,
			score: `${a}-${b}`,
			finish: period,
		});
	}
	completed.sort((x, y) => compareKeys([x.date, x.game_id], [y.date, y.game_id]));
	// Avoid inventing full L10 when there are fewer completed games.
	return completed.length >= 10 ? completed.slice(-10) : null;
}

export async function collectTeamAssets(
	ctx: PipelineContext,
	codes: readonly string[],
	season: string,
	day: string,
): Promise<TeamAssets> {
	const result: TeamAssets = {
		teams: {},
		logo_assets: {},
		audit: { form_ok: [], form_missing: {}, logos_ok: [], logos_missing: {} },
	};
	for (const team of [...new Set(codes)].sort()) {
		try {
			const url = `${NHL_CLUB}/${team}/${season}${Number.parseInt(season, 10) + 1}`;
			const payload = await fetchJson(ctx, url, "nhl_club_schedule", NhlClubScheduleSchema);
			const form = parseLastTen(payload, team, day);
			if (form === null) {
				result.audit.form_missing[team] = "Fewer than ten completed pre-slate regular-season games";
			} else {
				result.teams[team] = form;
				result.audit.form_ok.push(team);
			}
		} catch (error) {
			if (!isSourceOrValueError(error)) throw error;
			result.audit.form_missing[team] = errorText(error, 180);
		}
		try {
			const artwork = await ctx.fetch(`${LOGO_ROOT}/${team}_dark.svg`, "nhl_logo");
			if (artwork.length > 180_000 || !Buffer.from(artwork.subarray(0, 500)).includes("<svg")) {
				throw new ValueError("Team artwork was not valid SVG");
			}
			result.logo_assets[team] = `data:image/svg+xml;base64,${Buffer.from(artwork).toString("base64")}`;
			result.audit.logos_ok.push(team);
		} catch (error) {
			if (!isSourceOrValueError(error)) throw error;
			result.audit.logos_missing[team] = errorText(error, 180);
		}
	}
	return result;
}
