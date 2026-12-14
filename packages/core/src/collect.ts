/**
 * Port of src/collect.py (pure parts): fanduel-player-data release discovery,
 * skater game-log parsing, player L5/L10 windows, MoneyPuck 5v5 team windows.
 * `build` lives in pipelines/snapshot.ts.
 */
import { SourceFetchError, ValueError } from "./errors.ts";
import { compareKeys, pyFloat, pyRound, pySum, sortBy } from "./py.ts";
import type {
	PlayerMarketWindows,
	PlayerWindows,
	ReleaseSource,
	SkaterGame,
	TeamMetric,
	TeamWindow,
} from "./schemas/derived.ts";
import type { CsvRow, GithubContentsEntry } from "./schemas/sources.ts";

export const REPO = "xtheredshirtx/fanduel-player-data";
export const CSV_LIST = `https://api.github.com/repos/${REPO}/contents/NHL/csv`;
export const MONEY_ROOT = "https://moneypuck.com/moneypuck/playerData/teamGameByGame";
export const TEAMS = [
	"ANA",
	"BOS",
	"BUF",
	"CAR",
	"CBJ",
	"CGY",
	"CHI",
	"COL",
	"DAL",
	"DET",
	"EDM",
	"FLA",
	"LAK",
	"MIN",
	"MTL",
	"NJD",
	"NSH",
	"NYI",
	"NYR",
	"OTT",
	"PHI",
	"PIT",
	"SEA",
	"SJS",
	"STL",
	"TBL",
	"TOR",
	"UTA",
	"VAN",
	"VGK",
	"WPG",
	"WSH",
] as const;
/** MoneyPuck uses standard NHL abbreviations, while some source datasets use TB/SJ/LA. */
export const ALIASES: Readonly<Record<string, string>> = { TB: "TBL", SJ: "SJS", LA: "LAK", ANH: "ANA", UTAH: "UTA" };
/** label -> [MoneyPuck column, per-60 rate?] in output order. */
export const METRICS: ReadonlyArray<readonly [TeamMetric, string, boolean]> = [
	["xgf60", "xGoalsFor", true],
	["xga60", "xGoalsAgainst", true],
	["cf60", "shotAttemptsFor", true],
	["ca60", "shotAttemptsAgainst", true],
	["ff60", "unblockedShotAttemptsFor", true],
	["fa60", "unblockedShotAttemptsAgainst", true],
	["hdf60", "highDangerShotsFor", true],
	["hda60", "highDangerShotsAgainst", true],
	["xg_share", "xGoalsPercentage", false],
	["corsi_share", "corsiPercentage", false],
	["fenwick_share", "fenwickPercentage", false],
];
const SHARE_PAIRS: Readonly<Record<string, readonly [string, string]>> = {
	xg_share: ["xGoalsFor", "xGoalsAgainst"],
	corsi_share: ["shotAttemptsFor", "shotAttemptsAgainst"],
	fenwick_share: ["unblockedShotAttemptsFor", "unblockedShotAttemptsAgainst"],
};

/** One MoneyPuck 5v5 team game row selected by `parseTeamGames`. */
export interface TeamGameRow {
	date: string;
	game_id: string;
	seconds: number;
	raw: CsvRow;
}

/** Errors the legacy handlers caught as `ValueError`/`URLError`/`TimeoutError`/`UnicodeDecodeError`
 * (JSON decode errors are ValueErrors in Python). */
export function isSourceOrValueError(error: unknown): boolean {
	return error instanceof ValueError || error instanceof SourceFetchError || error instanceof SyntaxError;
}

/** Python `repr()` of a str. */
export function pyStrRepr(text: string): string {
	const quote = text.includes("'") && !text.includes('"') ? '"' : "'";
	const body = text.replaceAll("\\", "\\\\").replaceAll("\n", "\\n").replaceAll("\r", "\\r").replaceAll("\t", "\\t");
	return quote + (quote === "'" ? body.replaceAll("'", "\\'") : body) + quote;
}

/** Python `repr()` of a list of str. */
export function pyListRepr(items: readonly string[]): string {
	return `[${items.map(pyStrRepr).join(", ")}]`;
}

/** Python `str()` of an optional JSON value (None for null/undefined). */
export function pyStr(value: unknown): string {
	if (value === null || value === undefined) return "None";
	if (value === true) return "True";
	if (value === false) return "False";
	return String(value);
}

export function canonical(name: string): string {
	const code = name.trim().toUpperCase();
	return ALIASES[code] ?? code;
}

/** `f"{season}-{int(season[-2:])+1:02d}"`, e.g. 2026 -> 2026-27. */
export function seasonLabel(season: string): string {
	return `${season}-${String(Number.parseInt(season.slice(-2), 10) + 1).padStart(2, "0")}`;
}

function integer(value: unknown, field: string): number {
	const x = pyFloat(value);
	if (!Number.isFinite(x) || x < 0 || !Number.isInteger(x)) {
		throw new ValueError(`Invalid ${field}: ${typeof value === "string" ? pyStrRepr(value) : pyStr(value)}`);
	}
	return x;
}

function number(value: unknown): number | null {
	if (value === null || value === undefined || value === "") return null;
	const v = pyFloat(value);
	return Number.isFinite(v) ? v : null;
}

export function discover(directory: readonly GithubContentsEntry[], prefix: string, season: string): ReleaseSource {
	const quote = (s: string) => s.replace(/[\\^$.*+?()[\]{}|-]/g, "\\$&");
	const pattern = new RegExp(`^${quote(prefix)}_game_log_${quote(season)}_as_of_(\\d{4}-\\d{2}-\\d{2})\\.csv$`);
	let best: [string, GithubContentsEntry] | null = null;
	for (const entry of directory) {
		const m = pattern.exec(entry.name ?? "");
		if (!m || !entry.download_url) continue;
		// max() keeps the first maximal element.
		if (best === null || m[1] > best[0]) best = [m[1], entry];
	}
	if (best === null) throw new Error(`No current ${season} ${prefix} game-log CSV in repository`);
	const [releaseDate, entry] = best;
	return { release_date: releaseDate, url: entry.download_url as string, sha: entry.sha, name: entry.name };
}

const SKATER_REQUIRED = ["Date", "Player", "ID", "Team", "Opp", "Season", "Assists", "Blocked Shots", "Goals", "Shots"];

export function parseSkaters(rows: readonly CsvRow[], season: string, asOf: string): SkaterGame[] {
	const first = rows[0];
	const missing = SKATER_REQUIRED.filter((c) => !(c in first)).sort();
	if (missing.length) throw new ValueError(`Missing skater columns: ${pyListRepr(missing)}`);
	const records: SkaterGame[] = [];
	const seen = new Set<string>();
	for (const r of rows) {
		const date = r.Date as string;
		if (r.Season !== season || date > asOf) continue;
		if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new ValueError("Bad game date");
		const id = r.ID as string;
		const team = canonical(r.Team as string);
		const key = JSON.stringify([id, date, team]);
		if (seen.has(key)) {
			throw new ValueError(`Duplicate skater game: (${pyStrRepr(id)}, ${pyStrRepr(date)}, ${pyStrRepr(team)})`);
		}
		seen.add(key);
		const goals = integer(r.Goals, "goals");
		const assists = integer(r.Assists, "assists");
		records.push({
			date,
			player: r.Player as string,
			source_player_id: id,
			team,
			opponent: canonical(r.Opp as string),
			position: r.Pos ?? "",
			goals,
			assists,
			points: goals + assists,
			shots: integer(r.Shots, "shots"),
			blocks: integer(r["Blocked Shots"], "blocks"),
		});
	}
	if (!records.length) throw new ValueError("No eligible skater rows");
	return records;
}

const MARKET_FIELDS = [
	["sog2", "shots", 2],
	["blocks2", "blocks", 2],
	["points1", "points", 1],
	["assists1", "assists", 1],
] as const;

export function playerWindows(records: readonly SkaterGame[]): PlayerWindows[] {
	// Source ID is stable within this provider, NOT the official NHL player ID.
	const byPlayer = new Map<string, SkaterGame[]>();
	for (const r of records) {
		const list = byPlayer.get(r.source_player_id);
		if (list) list.push(r);
		else byPlayer.set(r.source_player_id, [r]);
	}
	const result: PlayerWindows[] = [];
	for (const [pid, unsorted] of byPlayer) {
		const items = sortBy(unsorted, (x) => [x.date, x.team]);
		const last = items[items.length - 1];
		const window = (n: number): PlayerMarketWindows | null => {
			if (items.length < n) return null;
			const subset = items.slice(-n);
			const out = {} as PlayerMarketWindows;
			for (const [metric, field, threshold] of MARKET_FIELDS) {
				const hits = subset.filter((r) => r[field] >= threshold).length;
				out[metric] = {
					hits,
					games: n,
					rate: pyRound(hits / n, 3),
					mean: pyRound(subset.reduce((s, r) => s + r[field], 0) / n, 3),
				};
			}
			return out;
		};
		result.push({
			player: last.player,
			source_player_id: pid,
			latest_team: last.team,
			position: last.position,
			last_date: last.date,
			games_in_source: items.length,
			l5: window(5),
			l10: window(10),
			recent_games: items.slice(-10),
		});
	}
	return sortBy(result, (x) => [x.latest_team, x.player]);
}

const TIME_COLUMNS = ["iceTime", "icetime", "timeOnIce", "time_on_ice"];
const TACTICAL_COLUMNS = [
	"xGoalsFor",
	"xGoalsAgainst",
	"shotAttemptsFor",
	"shotAttemptsAgainst",
	"unblockedShotAttemptsFor",
	"unblockedShotAttemptsAgainst",
	"highDangerShotsFor",
	"highDangerShotsAgainst",
];

export function parseTeamGames(rows: readonly CsvRow[], team: string, season: string, asOf: string): TeamGameRow[] {
	if (!rows.length) throw new ValueError("Empty MoneyPuck CSV");
	const columns = Object.keys(rows[0]);
	const missing = ["gameId", "gameDate"].filter((c) => !(c in rows[0])).sort();
	if (missing.length) {
		throw new ValueError(
			`Missing MoneyPuck columns: ${pyListRepr(missing)}; available=${pyListRepr(columns.slice(0, 55))}`,
		);
	}
	// MoneyPuck team-by-game uses iceTime (camelCase); player-by-game uses icetime.
	const timeColumn = TIME_COLUMNS.find((c) => c in rows[0]);
	if (timeColumn === undefined) {
		throw new ValueError(`No recognized 5v5 time column; available=${pyListRepr(columns.slice(0, 75))}`);
	}
	const selected = new Map<string, TeamGameRow>();
	for (const r of rows) {
		if (r.situation !== "5on5") continue;
		if (r.season && r.season !== season.replaceAll("-", "")) {
			// MoneyPuck may encode season as starting year, not 202627.
			if (r.season !== season.slice(0, 4)) continue;
		}
		const date = pyStr(r.gameDate).replaceAll("-", "").slice(0, 8);
		if (!/^\d{8}$/.test(date)) continue;
		const parsed = `${date.slice(0, 4)}-${date.slice(4, 6)}-${date.slice(6, 8)}`;
		if (parsed > asOf) continue;
		const position = r.position;
		if (!(position === undefined || position === "Team Level" || position === "Team" || position === "")) {
			// MoneyPuck team files often have position='Team Level'.
			continue;
		}
		const gameId = r.gameId as string;
		if (selected.has(gameId)) throw new ValueError(`Duplicate 5v5 row for ${team} game ${gameId}`);
		const seconds = number(r[timeColumn]);
		if (!seconds || seconds <= 0) throw new ValueError(`Missing 5v5 TOI for ${team} ${gameId}`);
		selected.set(gameId, { date: parsed, game_id: gameId, seconds, raw: r });
	}
	if (!selected.size) {
		const head = rows.slice(0, 200);
		const situations = [...new Set(head.map((r) => pyStr(r.situation)))].sort();
		const positions = [...new Set(head.map((r) => pyStr(r.position)))].sort();
		throw new ValueError(
			`No eligible 5v5 rows for ${team}; rows=${rows.length}, ` +
				`situations=${pyListRepr(situations.slice(0, 12))}, positions=${pyListRepr(positions.slice(0, 12))}, ` +
				`columns=${pyListRepr(columns.slice(0, 35))}`,
		);
	}
	const sample = selected.values().next().value?.raw as CsvRow;
	const absent = TACTICAL_COLUMNS.filter((c) => !(c in sample));
	if (absent.length) {
		throw new ValueError(
			`Missing mandatory MoneyPuck tactical metrics ${pyListRepr(absent)}; available=${pyListRepr(Object.keys(sample).slice(0, 75))}`,
		);
	}
	return [...selected.values()].sort((a, b) => compareKeys([a.date, a.game_id], [b.date, b.game_id]));
}

export function teamWindow(games: readonly TeamGameRow[], n: number): TeamWindow | null {
	if (games.length < n) return null;
	const chosen = games.slice(-n);
	const seconds = pySum(chosen.map((g) => g.seconds));
	if (seconds <= 0) return null;
	const out: Record<string, unknown> = {
		games: n,
		first_date: chosen[0].date,
		last_date: chosen[chosen.length - 1].date,
		game_ids: chosen.map((g) => g.game_id),
	};
	for (const [label, column, per60] of METRICS) {
		const vals = chosen.map((g) => number(g.raw[column]));
		if (vals.some((v) => v === null)) out[label] = null;
		else if (per60) out[label] = pyRound((pySum(vals as number[]) * 3600) / seconds, 3);
		else {
			// IMPORTANT: Shares are calculated from event totals when available.
			const [forCol, againstCol] = SHARE_PAIRS[label];
			const a = chosen.map((g) => number(g.raw[forCol]));
			const b = chosen.map((g) => number(g.raw[againstCol]));
			const complete = [...a, ...b].every((v) => v !== null);
			const denominator = complete ? pySum(a as number[]) + pySum(b as number[]) : 0;
			out[label] = denominator ? pyRound(pySum(a as number[]) / denominator, 4) : null;
		}
	}
	return out as unknown as TeamWindow;
}
