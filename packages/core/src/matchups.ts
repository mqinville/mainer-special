/**
 * Port of src/matchups.py (pure parts). Builds a date-scoped NHL matchup
 * screening feed from independently sourced games. No betting odds, predicted
 * hit probabilities, verified goalies or line deployments.
 * `main` orchestration lives in pipelines/matchups.ts.
 */
import { canonical, pyStr } from "./collect.ts";
import type { UsageRecord } from "./deployment.ts";
import { ValueError } from "./errors.ts";
import { classifyMomentum } from "./momentum.ts";
import { isNumber, pyFixed, pyG, pyRound, sortBy, truthy } from "./py.ts";
import {
	type Assessment,
	type CollectorSnapshot,
	type FormGame,
	type Interest,
	isUpcomingState,
	type Market,
	type MatchupFeed,
	type MatchupGame,
	type MatchupGameInfo,
	type PlayerOpportunity,
	type Screening,
	type TeamAssets,
	type TeamWindow,
} from "./schemas/derived.ts";
import { type NhlScoreGame, NhlScoreSchema } from "./schemas/sources.ts";
import { shortlist } from "./shortlist.ts";
import { assertIsoDay, daysBetween, easternIso, priorDay, slateDay, utcIso } from "./time.ts";

export const NHL_SCORE = "https://api-web.nhle.com/v1/score";
export const METRIC_FIT: Readonly<Record<Market, readonly [string, string]>> = {
	sog2: ["ca60", "cf60"],
	blocks2: ["cf60", "ca60"],
	points1: ["xga60", "xgf60"],
	assists1: ["xga60", "xgf60"],
};

/** Team metric values keyed by column (a TeamWindow or a partial test fixture). */
type Metrics = Readonly<Record<string, unknown>>;
type Peers = Readonly<Record<string, readonly number[]>>;
type Form = ReadonlyArray<{ result?: string }>;

const metric = (window: Metrics | null | undefined, key: string): unknown => window?.[key];

function abbrevText(side: NhlScoreGame["awayTeam"]): string {
	const abbrev = side?.abbrev ?? "";
	if (typeof abbrev !== "string") throw new TypeError("'dict' object has no attribute 'strip'");
	return canonical(abbrev);
}

/** Default to pregame evidence collection; opt in to full-day research. */
export function parseGames(
	payload: unknown,
	day: string,
	now: Date,
	{ fullSlate = false }: { fullSlate?: boolean } = {},
): MatchupGameInfo[] {
	if (typeof payload !== "object" || payload === null || !("games" in payload) || !Array.isArray(payload.games)) {
		throw new ValueError("NHL score API did not provide a games array");
	}
	const parsed = NhlScoreSchema.safeParse(payload);
	if (!parsed.success) {
		const issue = parsed.error.issues[0];
		throw new ValueError(`NHL score API payload failed validation: ${issue?.path.join(".")}: ${issue?.message}`);
	}
	const upcoming: MatchupGameInfo[] = [];
	for (const game of parsed.data.games) {
		if (Number.parseInt(String(game.gameType ?? 2), 10) !== 2) continue;
		const gameId = game.id;
		const away = abbrevText(game.awayTeam);
		const home = abbrevText(game.homeTeam);
		const status = String(game.gameState ?? "").toUpperCase();
		const start = game.startTimeUTC;
		if (!(gameId && away && home && start)) {
			throw new ValueError(`NHL game missing identity, teams, or scheduled time: ${pyStr(gameId)}`);
		}
		const text = start.replace("Z", "+00:00");
		const instant = Date.parse(text);
		if (Number.isNaN(instant)) throw new ValueError(`Invalid isoformat string: '${text}'`);
		if (!/[+-]\d{2}:\d{2}(:\d{2})?$/.test(text)) throw new ValueError(`Unzoned start timestamp for ${gameId}`);
		const dt = new Date(instant);
		if (slateDay(dt) !== day) continue;
		if (!fullSlate && (!isUpcomingState(status) || dt.getTime() <= now.getTime())) continue;
		const venue = game.venue || {};
		upcoming.push({
			id: String(gameId),
			away,
			home,
			start_utc: utcIso(dt),
			start_eastern: easternIso(dt),
			game_state: status,
			venue: typeof venue === "object" ? (venue.default ?? null) : null,
		});
	}
	return sortBy(upcoming, (x) => [x.start_utc, x.id]);
}

/** Empirical rank; reference context, not a predictive probability. */
export function percentRank(value: unknown, peers: readonly number[] | undefined): number | null {
	if (!isNumber(value) || !peers?.length) return null;
	return pyRound((100 * peers.filter((x) => x <= value).length) / peers.length, 1);
}

/**
 * League-relative concordance of recent offensive and defensive pressure.
 * Percentile ranks describe team history among 32 teams, not future win/hit odds.
 */
export function classifyForShots(
	off: Metrics | null | undefined,
	defensive: Metrics | null | undefined,
	peers: Peers,
): string[] {
	if (!truthy(off) || !truthy(defensive)) return [];
	const checks = [
		["cf60", "ca60", "shot-attempt pressure"],
		["xgf60", "xga60", "expected-goal pressure"],
		["ff60", "fa60", "unblocked-attempt pressure"],
		["hdf60", "hda60", "high-danger chance pressure"],
	] as const;
	const signals: string[] = [];
	for (const [offensiveCol, defensiveCol, label] of checks) {
		const o = percentRank(metric(off, offensiveCol), peers[offensiveCol] ?? []);
		const d = percentRank(metric(defensive, defensiveCol), peers[defensiveCol] ?? []);
		if (o !== null && d !== null && o >= 60 && d >= 60) {
			signals.push(
				`${label}: attacking team at league P${pyG(o)} in ${offensiveCol}, ` +
					`defending opponent at P${pyG(d)} in ${defensiveCol} ` +
					"(higher against means more permissive)",
			);
		}
	}
	return signals;
}

/** Descriptive, auditable comparison; NOT a prediction or estimated win probability. */
export function assessMatchup(
	away5: Metrics | null | undefined,
	home5: Metrics | null | undefined,
	awayL5: Metrics | null | undefined,
	homeL5: Metrics | null | undefined,
	awayForm: Form | null | undefined,
	homeForm: Form | null | undefined,
	away: string,
	home: string,
): Assessment {
	if (!truthy(away5) || !truthy(home5)) return { status: "insufficient_data", lean: null, notes: [] };
	const notes: string[] = [];
	// Compare direct, directionally interpretable 5v5 team metrics.
	const comparable = [
		["xg_share", "expected-goal share", true, 0.06],
		["xgf60", "expected goals generated per 60", true, 0.5],
		["xga60", "expected goals conceded per 60", false, 0.5],
	] as const;
	const advantages: Record<string, number> = { [away]: 0, [home]: 0 };
	for (const [key, label, higher, threshold] of comparable) {
		const av = metric(away5, key);
		const hv = metric(home5, key);
		if (!isNumber(av) || !isNumber(hv)) continue;
		// positive means home team is better
		const delta = higher ? hv - av : av - hv;
		if (Math.abs(delta) >= threshold) {
			advantages[delta > 0 ? home : away] += 1;
			if (key === "xg_share") {
				notes.push(`L10 5v5 ${label}: ${home} ${pyFixed(hv * 100, 1)}% vs ${away} ${pyFixed(av * 100, 1)}%`);
			} else notes.push(`L10 5v5 ${label}: ${home} ${pyFixed(hv, 2)} vs ${away} ${pyFixed(av, 2)}`);
		}
	}
	for (const [code, form] of [
		[away, awayForm],
		[home, homeForm],
	] as const) {
		if (form && form.length === 10) {
			const last5 = form.slice(-5);
			const wins = last5.filter((x) => x.result === "W").length;
			const losses = last5.filter((x) => x.result === "L").length;
			const otl = last5.filter((x) => x.result === "OTL").length;
			notes.push(`${code} recent form: ${wins}-${losses}-${otl} over last 5 games`);
		}
	}
	// Trends are context: an L5 downturn can undercut L10 superiority.
	for (const [code, recent] of [
		[away, awayL5],
		[home, homeL5],
	] as const) {
		const share = metric(recent, "xg_share");
		if (truthy(recent) && isNumber(share) && share < 0.5) {
			notes.push(`${code} L5 5v5 xG share is below 50% (${pyFixed(share * 100, 1)}%)`);
		}
	}
	const awayScore = advantages[away];
	const homeScore = advantages[home];
	let lean: string | null = null;
	if (homeScore >= 2 && homeScore > awayScore) lean = home;
	else if (awayScore >= 2 && awayScore > homeScore) lean = away;
	return {
		status: "descriptive_only",
		lean,
		advantages,
		notes,
		limitations:
			"Not a win probability, betting recommendation, or home/away-adjusted model. Goalies, injuries, lineups, and odds unverified.",
	};
}

/**
 * Evidence alignment for review priority only; no betting probability or value claim.
 * Strong alignment requires a clear L10 lean (>=2 of 3 comparisons), the same
 * direction in recent L5 xG share, winner-side xG share >50%, and supporting L5
 * game results. Conflicts stay visible.
 */
export function classifyInterest(
	assessment: { status?: string; lean?: string | null },
	awayL5: Metrics | null | undefined,
	homeL5: Metrics | null | undefined,
	awayForm: Form | null | undefined,
	homeForm: Form | null | undefined,
	tactical: Readonly<Record<string, readonly string[]>>,
	_away: string,
	home: string,
): Interest {
	if (assessment.status !== "descriptive_only") return { level: "unavailable", label: "Data incomplete", reasons: [] };
	const lean = assessment.lean;
	const tacticalCount = Object.values(tactical).reduce((s, v) => s + v.length, 0);
	if (!lean) {
		if (tacticalCount) {
			return {
				level: "watch",
				label: "Specific pressure signal",
				reasons: [`${tacticalCount} offense-versus-defense pressure signal(s), but no clear overall L10 advantage`],
			};
		}
		return { level: "neutral", label: "No strong alignment", reasons: ["No clear multi-metric L10 advantage"] };
	}
	const favoredIsHome = lean === home;
	const favoredL5 = favoredIsHome ? homeL5 : awayL5;
	const opposingL5 = favoredIsHome ? awayL5 : homeL5;
	const form = favoredIsHome ? homeForm : awayForm;
	const reasons: string[] = [];
	const favoredShare = metric(favoredL5, "xg_share");
	const opposingShare = metric(opposingL5, "xg_share");
	const recentConsistent =
		isNumber(favoredShare) && isNumber(opposingShare) && favoredShare > 0.5 && favoredShare > opposingShare;
	if (!recentConsistent) reasons.push("Recent L5 5v5 xG share does not strongly confirm the L10 advantage");
	let resultsConsistent = false;
	if (form !== null && form !== undefined && form.length === 10) {
		const wins = form.slice(-5).filter((g) => g.result === "W").length;
		resultsConsistent = wins >= 3;
		if (!resultsConsistent) reasons.push(`${lean} won only ${wins} of its last five games`);
	} else reasons.push("Last-five result record unavailable");
	if (recentConsistent && resultsConsistent) {
		return {
			level: "strong",
			label: "Strong alignment",
			reasons: [
				`${lean} leads multiple L10 5v5 comparisons`,
				`${lean} also controls more than 50% of L5 expected goals`,
				"At least three wins in the last five completed games",
			],
		};
	}
	return {
		level: "mixed",
		label: "Mixed evidence",
		reasons: [`${lean} leads multiple L10 5v5 comparisons`, ...reasons],
	};
}

type HitWindow = { hits: number; games: number };

/**
 * Auditable sorting label, never a predicted hit probability or value assessment.
 * Percentiles refer to TEAM 5v5 rates; skater histories are individual
 * all-situations games. These data cannot establish TOI, shifts, lineup status
 * or pricing edges.
 */
export function screenPlayerEvidence(
	ten: HitWindow,
	five: HitWindow | null | undefined,
	opponentPercentile: number | null,
	ownTeamPercentile: number | null,
	market: string,
): Screening {
	const tenHits = ten.hits;
	const fiveHits = truthy(five) ? (five as HitWindow).hits : null;
	const notes = [`Recorded ${tenHits}/${ten.games} hits in L10 appearances`];
	const cautions: string[] = [];
	if (fiveHits !== null) {
		notes.push(`Recent L5: ${fiveHits}/${(five as HitWindow).games} hits`);
		if (fiveHits <= 2) cautions.push("Recent L5 results do not reinforce longer-term consistency");
	} else cautions.push("L5 skater history unavailable");
	if (opponentPercentile !== null) {
		notes.push(`Opponent defensive context: league P${pyG(opponentPercentile)} in relevant 5v5 event rate`);
		if (opponentPercentile < 40) {
			cautions.push("Opponent's recent team rate is less permissive than most of the league");
		}
	} else cautions.push("Opponent 5v5 context unavailable");
	if (ownTeamPercentile !== null) notes.push(`Own-team supporting 5v5 rate: league P${pyG(ownTeamPercentile)}`);
	else cautions.push("Own-team supporting rate unavailable");
	// Avoid treating 5v5 team pressure as a player-level projection.
	const strongHistory = tenHits >= 8 && fiveHits !== null && fiveHits >= 4;
	const defensiveSupport = opponentPercentile !== null && opponentPercentile >= 60;
	const teamSupport = ownTeamPercentile !== null && ownTeamPercentile >= 50;
	let tier: Screening["tier"];
	let label: string;
	if (strongHistory && defensiveSupport && teamSupport && !cautions.length) {
		tier = "aligned";
		label = "History + matchup aligned";
	} else if (strongHistory) {
		tier = "history";
		label = "History-led";
	} else if (defensiveSupport && tenHits >= 7 && fiveHits !== null && fiveHits >= 3) {
		tier = "context";
		label = "Matchup-supported";
	} else {
		tier = "mixed";
		label = "Mixed / monitor";
	}
	if (market === "points1" || market === "assists1") {
		cautions.push("Points/assists may occur on special teams; matchup context is only 5v5");
	}
	return {
		tier,
		label,
		evidence: notes,
		cautions,
		method:
			"Qualitative screening based on actual L10/L5 game hits plus team 5v5 league percentiles. No probability or odds calibration.",
	};
}

/** The parts of a collector player record the matchup screen reads. */
export interface ScreenPlayer {
	player: string;
	source_player_id: string;
	latest_team?: string;
	l5?: Partial<Record<Market, HitWindow>> | null;
	l10?: Partial<Record<Market, HitWindow>> | null;
	recent_games?: ReadonlyArray<{ shots?: unknown }> | null;
}

const TIER_RANK: Record<string, number> = { aligned: 0, history: 1, context: 2, mixed: 3 };
const l5Rank = (x: PlayerOpportunity) => -(x.l5_hits !== null ? x.l5_hits : -1);

/**
 * Select strongest candidate histories within each market, not just globally.
 * A market-specific cap prevents points from crowding out SOG or blocks.
 */
export function choosePlayers(
	players: readonly ScreenPlayer[],
	team: string,
	opponent: string,
	team5v5: Metrics | null | undefined,
	opp5v5: Metrics | null | undefined,
	peers: Peers,
	limitPerMarket = 8,
	deployment: Readonly<Record<string, UsageRecord>> | null = null,
): PlayerOpportunity[] {
	const grouped = new Map<Market, PlayerOpportunity[]>(
		(Object.keys(METRIC_FIT) as Market[]).map((market) => [market, []]),
	);
	for (const player of players) {
		if (player.latest_team !== team || player.l10 === null || player.l10 === undefined) continue;
		for (const [market, [defensiveCol, offensiveCol]] of Object.entries(METRIC_FIT) as [
			Market,
			readonly [string, string],
		][]) {
			const ten = player.l10[market];
			let five = player.l5?.[market] ?? null;
			if (ten === null || ten === undefined || ten.games !== 10 || ten.hits < 6) continue;
			if (five !== null && five.games !== 5) five = null;
			const dval = (metric(opp5v5, defensiveCol) ?? null) as number | null;
			const aval = (metric(team5v5, offensiveCol) ?? null) as number | null;
			const oppP = percentRank(dval, peers[defensiveCol] ?? []);
			const teamP = percentRank(aval, peers[offensiveCol] ?? []);
			const screening = screenPlayerEvidence(ten, five, oppP, teamP, market);
			const usage = deployment?.[`${team}:${player.source_player_id}`] ?? null;
			const momentum = classifyMomentum(player, usage);
			const hasFive = truthy(five);
			(grouped.get(market) as PlayerOpportunity[]).push({
				player: player.player,
				source_player_id: player.source_player_id,
				team,
				opponent,
				market,
				l10_hits: ten.hits,
				l10_games: ten.games,
				l5_hits: hasFive ? (five as HitWindow).hits : null,
				l5_games: hasFive ? (five as HitWindow).games : null,
				historical_rate_l10: pyRound(ten.hits / ten.games, 3),
				opponent_5v5_column: defensiveCol,
				opponent_5v5_value: dval,
				opponent_league_percentile: oppP,
				own_team_5v5_column: offensiveCol,
				own_team_5v5_value: aval,
				own_team_league_percentile: teamP,
				screening,
				deployment: usage,
				opportunity_momentum: momentum,
				opportunity_notes: [
					"History threshold: at least 6 of last 10 recorded appearances",
					"Opponent and own-team 5v5 rates are contextual, not player-level predictions",
					"Lineup, minutes, PP deployment, goalie and odds unverified",
				],
			});
		}
	}
	const selected: PlayerOpportunity[] = [];
	for (const records of grouped.values()) {
		const sorted = sortBy(records, (x) => [
			TIER_RANK[x.screening.tier],
			-x.l10_hits,
			l5Rank(x),
			x.player,
			x.source_player_id,
		]);
		selected.push(...sorted.slice(0, limitPerMarket));
	}
	return sortBy(selected, (x) => [TIER_RANK[x.screening.tier], -x.l10_hits, l5Rank(x), x.player, x.market]);
}

/** The deployment payload `buildMatchupFeed` reads (`gatherDeployment` output or the unavailable stub). */
export interface UsageData {
	players?: Readonly<Record<string, UsageRecord>>;
	audit?: MatchupFeed["deployment_audit"];
}

/** Snapshot fields the matchup screen reads. */
export type MatchupSnapshot = Pick<CollectorSnapshot, "schema_version" | "as_of"> & {
	teams: Readonly<
		Record<string, { l5?: TeamWindow | null; l10?: TeamWindow | null; last_date?: string | null } | undefined>
	>;
	players: readonly ScreenPlayer[];
};

const PEER_METRICS = ["cf60", "ca60", "xgf60", "xga60", "ff60", "fa60", "hdf60", "hda60"] as const;

/** Python `matchups.build`. */
export function buildMatchupFeed(
	snapshot: MatchupSnapshot,
	payload: unknown,
	day: string,
	now: Date,
	{
		teamAssets = null,
		usageData = null,
		fullSlate = false,
	}: { teamAssets?: TeamAssets | null; usageData?: UsageData | null; fullSlate?: boolean } = {},
): MatchupFeed {
	if (snapshot.schema_version !== "mainer-collector-v1") throw new ValueError("Invalid source snapshot version");
	if (assertIsoDay(snapshot.as_of) > assertIsoDay(day)) {
		throw new ValueError("Snapshot claims future data relative to slate");
	}
	if (fullSlate && snapshot.as_of !== priorDay(day)) {
		throw new ValueError("Full-slate research requires a prior-day historical cutoff");
	}
	const teams = snapshot.teams;
	const peers: Record<string, number[]> = {};
	for (const m of PEER_METRICS) {
		peers[m] = [];
		for (const t of Object.values(teams)) {
			const value = metric(t?.l10, m);
			if (t?.l10 !== null && t?.l10 !== undefined && isNumber(value)) peers[m].push(value);
		}
	}
	const out: MatchupGame[] = [];
	const usage = usageData?.players ?? {};
	const assets: TeamAssets = teamAssets ?? {
		teams: {},
		logo_assets: {},
		audit: { form_ok: [], form_missing: {}, logos_ok: [], logos_missing: {} },
	};
	const formOf = (code: string): FormGame[] | null => assets.teams[code] ?? null;
	for (const game of parseGames(payload, day, now, { fullSlate })) {
		const a = teams[game.away] ?? {};
		const h = teams[game.home] ?? {};
		const away5 = a.l10 ?? null;
		const home5 = h.l10 ?? null;
		// No false guarantees when a late-arriving date changes the source.
		const freshness: Record<string, { last_game_date: string | null; days_old: number | null; ok: boolean }> = {};
		for (const [code, team] of [
			[game.away, a],
			[game.home, h],
		] as const) {
			const last = team.last_date ?? null;
			const age = last ? daysBetween(last, day) : null;
			freshness[code] = { last_game_date: last, days_old: age, ok: age !== null && 0 <= age && age <= 7 };
		}
		const dataReady = Object.values(freshness).every((x) => x.ok) && away5 !== null && home5 !== null;
		const tactical = {
			away_attacking_home: dataReady ? classifyForShots(away5, home5, peers) : [],
			home_attacking_away: dataReady ? classifyForShots(home5, away5, peers) : [],
		};
		const assessment: Assessment = dataReady
			? assessMatchup(away5, home5, a.l5, h.l5, formOf(game.away), formOf(game.home), game.away, game.home)
			: { status: "insufficient_data", lean: null, notes: [] };
		const interest = classifyInterest(
			assessment,
			a.l5,
			h.l5,
			formOf(game.away),
			formOf(game.home),
			tactical,
			game.away,
			game.home,
		);
		out.push({
			game,
			data_status: dataReady ? "ready" : "stale_or_incomplete",
			source_freshness: freshness,
			last10_form: { away: formOf(game.away), home: formOf(game.home) },
			team_logos: { away: assets.logo_assets[game.away] ?? null, home: assets.logo_assets[game.home] ?? null },
			away_team: { l5: a.l5 ?? null, l10: away5 },
			home_team: { l5: h.l5 ?? null, l10: home5 },
			tactical_signals: tactical,
			matchup_assessment: assessment,
			review_interest: interest,
			player_opportunities: {
				[game.away]: dataReady
					? choosePlayers(snapshot.players, game.away, game.home, away5, home5, peers, 8, usage)
					: [],
				[game.home]: dataReady
					? choosePlayers(snapshot.players, game.home, game.away, home5, away5, peers, 8, usage)
					: [],
			},
			unverified: [
				"confirmed starting goalies",
				"injury report",
				"line combinations",
				"power-play usage",
				"sportsbook lines/odds",
			],
		});
	}
	// Keep original slate indices when excluding already started research rows.
	const upcomingIds = new Set(parseGames(payload, day, now).map((g) => g.id));
	const eligible = out.map((row) => (upcomingIds.has(row.game.id) ? row : { ...row, data_status: "started" as const }));
	return {
		schema_version: "mainer-matchups-v1",
		slate_date_eastern: day,
		generated_at_utc: utcIso(now),
		data_snapshot_as_of: snapshot.as_of,
		schedule_source: `${NHL_SCORE}/${day}`,
		screening_definition: "at least 6/10 observed hits; not a prediction, recommendation, or bet",
		team_asset_audit: assets.audit,
		deployment_audit: usageData?.audit ?? { status: "unavailable" },
		slate_shortlist: shortlist(eligible),
		slate_shortlist_method:
			"Up to 8 historical player-market screens: evidence alignment, usage momentum, then observed L10/L5; maximum 2 per matchup, 3 per market, 1 per player. No odds or projected probabilities.",
		games: out,
		games_upcoming: out.length,
	};
}
