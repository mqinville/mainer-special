import type {
	DeploymentUsage,
	Market,
	MatchupFeed,
	MatchupGame,
	PlayerOpportunity,
} from "@mainer/core/schemas/derived";
import { type ReactNode, useState } from "react";
import {
	Disclosure,
	EvidenceLegend,
	ExternalLink,
	HitTicks,
	MomentumReadout,
	Muted,
	ResearchSection,
	SegmentedControl,
	StatTile,
	TierIcon,
	TrendLabel,
	Unavailable,
} from "#/components/research/primitives";
import { Badge } from "#/components/ui/badge";
import { Button } from "#/components/ui/button";
import { Input } from "#/components/ui/input";
import { Label } from "#/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "#/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "#/components/ui/table";
import { type PlayerUnit, specialTeamsForPlayer } from "#/lib/lineups";
import { CROSSMARKET_LABELS, isNum, type MarketFilter, marketLabel, PLAYER_MARKET_TABS, signed } from "#/lib/research";
import type { SlateSearch } from "#/lib/search";
import { cn } from "#/lib/utils";
import { MinimumSelect } from "./minimum-select";

export type PlayerFilters = Pick<SlateSearch, "market" | "team" | "playerMin" | "sort" | "q" | "all">;

const SORT_LABELS: Record<SlateSearch["sort"], string> = { l10: "Highest L10", l5: "Highest L5", name: "Name" };

/** Official all-situations TOI is shown only with at least 3 of the last 5 team games played. */
function hasToi(info: DeploymentUsage | null): info is DeploymentUsage & { avg_toi_last5_team_games_min: number } {
	return Boolean(info && info.recent_5_team_games_appearances >= 3 && isNum(info.avg_toi_last5_team_games_min));
}

function IceTimeCell({ info }: { info: DeploymentUsage | null }) {
	if (!hasToi(info)) return <Unavailable title="Insufficient verified official TOI coverage" />;
	const delta = info.toi_recent_change_min;
	return (
		<div className="flex flex-col gap-0.5">
			<span
				className="font-semibold tabular-nums"
				title="Official NHL all-situations average TOI across player appearances in the last 5 team games"
			>
				{info.avg_toi_last5_team_games_min.toFixed(1)} min
			</span>
			{isNum(delta) ? (
				<span
					className="text-xs text-muted-foreground tabular-nums"
					title="Change versus the prior five team games, requiring at least 3 appearances in each period"
				>
					{signed(delta, 1)}
				</span>
			) : (
				<span
					className="text-xs text-muted-foreground"
					title="Insufficient prior game appearances for a reliable comparison"
				>
					{info.recent_5_team_games_appearances}/5 played
				</span>
			)}
		</div>
	);
}

function situationSplit(info: DeploymentUsage | null): string | null {
	if (!info || !isNum(info.avg_5v5_toi_last5_min) || !isNum(info.avg_pp_5v4_toi_last5_min)) return null;
	return `${info.avg_5v5_toi_last5_min.toFixed(1)} / ${info.avg_pp_5v4_toi_last5_min.toFixed(1)}`;
}

function unitSummary(units: PlayerUnit[]): string {
	if (!units.length) return "PP / PK role not verified";
	return units.map((unit) => `${unit.key} ${unit.scope === "projected" ? "projected" : `on ${unit.date}`}`).join(" · ");
}

function UnitChips({ units }: { units: PlayerUnit[] }) {
	if (!units.length) return <span className="text-muted-foreground">PP / PK role not verified</span>;
	return (
		<>
			{units.map((unit) => (
				<span
					key={unit.key}
					className="inline-block bg-secondary px-1.5 py-0.5"
					title={`${unit.scope === "projected" ? "Projected unit" : "Observed prior-game unit"} · not confirmed for upcoming game`}
				>
					{unit.key} · {unit.scope === "projected" ? "Projected" : `Observed ${unit.date}`} ·{" "}
					<ExternalLink href={unit.url}>Source</ExternalLink>
				</span>
			))}
		</>
	);
}

function Caution({ children }: { children: ReactNode }) {
	return <li className="text-warning-foreground">{children}</li>;
}

/** Why a candidate was screened in: evidence, usage, situational split, unit references and cautions. */
function CandidateEvidence({ player, units }: { player: PlayerOpportunity; units: PlayerUnit[] }) {
	const screen = player.screening;
	const momentum = player.opportunity_momentum;
	const usage = player.deployment;
	return (
		<ul className="flex list-disc flex-col gap-2.5 pl-4.5 text-sm leading-normal text-foreground/90">
			{(screen?.evidence ?? []).map((line) => (
				<li key={line}>{line}</li>
			))}
			{momentum ? (
				<li>
					Opportunity momentum: {momentum.label} ({momentum.notes.join("; ")}). {momentum.method}
				</li>
			) : null}
			{usage && usage.avg_toi_last5_team_games_min !== null ? (
				<li>
					Official all-situations TOI: {usage.avg_toi_last5_team_games_min.toFixed(1)} min over{" "}
					{usage.recent_5_team_games_appearances} appearances in the last five TEAM games
					{isNum(usage.toi_recent_change_min)
						? ` (${signed(usage.toi_recent_change_min, 1)} min vs previous five team games)`
						: "; prior period has insufficient appearances"}
				</li>
			) : (
				<Caution>Official player ice time is not available for this screening window</Caution>
			)}
			{usage && isNum(usage.avg_5v5_toi_last5_min) && isNum(usage.avg_pp_5v4_toi_last5_min) ? (
				<li>
					Verified situation split (recent player appearances): 5v5 {usage.avg_5v5_toi_last5_min.toFixed(1)} min; power
					play (5v4) {usage.avg_pp_5v4_toi_last5_min.toFixed(1)} min per game (
					{usage.situational_recent_appearances ?? "unavailable"} appearances with both values)
				</li>
			) : (
				<Caution>5v5 versus 5v4 ice-time split unavailable or insufficiently verified</Caution>
			)}
			{units.length ? (
				<li>
					Historical special-teams reference:{" "}
					{units
						.map((unit) => `${unit.key} (${unit.scope === "projected" ? "projected" : `observed ${unit.date}`})`)
						.join("; ")}
					. See the dated source links below. This is not a confirmed next-game role.
				</li>
			) : (
				<Caution>
					No exact-name, dated PP/PK unit match verified for this player; absence from listed units does not prove zero
					special-teams time.
				</Caution>
			)}
			{(screen?.cautions ?? []).map((line) => (
				<Caution key={line}>{line}</Caution>
			))}
		</ul>
	);
}

/** Detail panel for the selected candidate. */
function CandidateDetail({ feed, player }: { feed: MatchupFeed; player: PlayerOpportunity }) {
	const units = specialTeamsForPlayer(feed, player, player.team);
	const percentile = isNum(player.opponent_league_percentile)
		? `P${player.opponent_league_percentile.toFixed(0)}`
		: "N/A";
	const split = situationSplit(player.deployment);
	return (
		<aside
			aria-labelledby="candidate-title"
			className="flex min-w-0 flex-[1_1_340px] flex-col gap-4.5 border bg-card p-6"
			data-candidate=""
		>
			<div className="flex flex-col gap-1">
				<p className="text-xs font-semibold text-muted-foreground">
					{player.team} · {marketLabel(player.market)}
				</p>
				<h3 id="candidate-title" className="flex items-center gap-2 text-2xl font-bold tracking-tight">
					<TierIcon tier={player.screening?.tier} />
					Why {player.player}?
				</h3>
			</div>
			<div className="grid grid-cols-2 gap-2.5">
				<StatTile label="Last 10">
					{player.l10_hits}/{player.l10_games}
				</StatTile>
				<StatTile label="Last 5">{player.l5_hits === null ? "—" : `${player.l5_hits}/${player.l5_games}`}</StatTile>
				<StatTile label="Ice time">
					{hasToi(player.deployment) ? (
						<>
							{player.deployment.avg_toi_last5_team_games_min.toFixed(1)}
							<span className="text-[13px] font-medium text-muted-foreground"> min</span>
						</>
					) : (
						<span className="text-base font-normal text-muted-foreground">Unavailable</span>
					)}
				</StatTile>
				<StatTile label="5-on-5 / power play">
					{split ?? <span className="text-base font-normal text-muted-foreground">Unavailable</span>}
				</StatTile>
			</div>
			<CandidateEvidence player={player} units={units} />
			<MomentumReadout momentum={player.opportunity_momentum} />
			<div className="flex flex-col gap-1.5 border-t border-rule pt-3.5 text-xs leading-normal text-muted-foreground">
				<span title="Opponent recent team 5v5 defensive metric and league percentile">
					Opponent context: {player.opponent_5v5_column} · {percentile}
				</span>
				<div className="flex flex-wrap gap-1.5">
					<UnitChips units={units} />
				</div>
			</div>
			<Muted>
				Situational TOI is sourced separately from MoneyPuck and refers only to 5v5 and 5v4, not all forms of
				even-strength or special-teams play. Ice time does not verify line assignments. Individual historical
				consistency and team 5v5 context are not a projected player hit rate or betting edge.
			</Muted>
		</aside>
	);
}

function playerKey(player: PlayerOpportunity): string {
	return `${player.team}:${player.source_player_id}:${player.market}`;
}

/** One team's candidates after the URL filters, sorted; the all-market view keeps the top 12. */
function teamCandidates(items: PlayerOpportunity[], filters: PlayerFilters): PlayerOpportunity[] {
	const search = filters.q.toLowerCase();
	const ordered = items
		.filter(
			(player) =>
				(filters.market === "all" || player.market === filters.market) &&
				player.l10_hits >= filters.playerMin &&
				(search === "" || player.player.toLowerCase().includes(search)),
		)
		.sort(comparator(filters.sort));
	return filters.all || filters.market !== "all" ? ordered : ordered.slice(0, 12);
}

function comparator(sort: SlateSearch["sort"]) {
	return (a: PlayerOpportunity, b: PlayerOpportunity) =>
		sort === "name"
			? a.player.localeCompare(b.player)
			: sort === "l5"
				? (b.l5_hits ?? -1) - (a.l5_hits ?? -1) || b.l10_hits - a.l10_hits
				: b.l10_hits - a.l10_hits || (b.l5_hits ?? -1) - (a.l5_hits ?? -1);
}

function CandidateTable({
	feed,
	rows,
	selected,
	onSelect,
}: {
	feed: MatchupFeed;
	rows: PlayerOpportunity[];
	selected: string;
	onSelect: (key: string) => void;
}) {
	const head = "text-xs font-semibold text-muted-foreground";
	return (
		<Table className="min-w-[680px]">
			<TableHeader>
				<TableRow className="border-rule hover:bg-transparent">
					<TableHead className={cn(head, "w-[28%]")}>Player</TableHead>
					<TableHead className={head}>Mark</TableHead>
					<TableHead className={head}>Last 10</TableHead>
					<TableHead className={head}>Last 5</TableHead>
					<TableHead className={head} title="Official all-situations average over the last 5 team games">
						Ice time
					</TableHead>
					<TableHead className={head}>Usage</TableHead>
				</TableRow>
			</TableHeader>
			<TableBody>
				{rows.map((player) => {
					const key = playerKey(player);
					const active = key === selected;
					const units = specialTeamsForPlayer(feed, player, player.team);
					const cell = cn("py-3.5", active && "bg-muted");
					return (
						<TableRow
							key={key}
							className="border-rule hover:bg-transparent"
							data-state={active ? "selected" : undefined}
						>
							<TableHead
								scope="row"
								className={cn("h-auto py-3.5 font-normal", active && "bg-muted shadow-[inset_3px_0_0_var(--brand)]")}
							>
								<div className="flex items-center gap-2">
									<TierIcon tier={player.screening?.tier} />
									<button
										type="button"
										aria-pressed={active}
										onClick={() => onSelect(key)}
										className="flex flex-col items-start gap-0.5 text-left outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
									>
										<span className="font-semibold text-foreground hover:text-brand">{player.player}</span>
										<span className="text-xs font-medium whitespace-normal text-muted-foreground">
											{player.team} · {unitSummary(units)}
										</span>
									</button>
								</div>
							</TableHead>
							<TableCell className={cell}>{marketLabel(player.market)}</TableCell>
							<TableCell className={cell}>
								<HitTicks hits={player.l10_hits} games={player.l10_games} />
							</TableCell>
							<TableCell className={cn(cell, "tabular-nums")}>
								{player.l5_hits === null ? "—" : `${player.l5_hits}/${player.l5_games}`}
							</TableCell>
							<TableCell className={cell}>
								<IceTimeCell info={player.deployment} />
							</TableCell>
							<TableCell className={cell}>
								<TrendLabel level={player.opportunity_momentum?.level} method={player.opportunity_momentum?.method} />
							</TableCell>
						</TableRow>
					);
				})}
			</TableBody>
		</Table>
	);
}

function CrossMarket({ game }: { game: MatchupGame }) {
	const grouped = new Map<string, { player: string; team: string; markets: Map<Market, number> }>();
	for (const [team, items] of Object.entries(game.player_opportunities ?? {})) {
		for (const item of items ?? []) {
			const key = `${team}:${item.source_player_id}`;
			let entry = grouped.get(key);
			if (!entry) {
				entry = { player: item.player, team, markets: new Map() };
				grouped.set(key, entry);
			}
			const existing = entry.markets.get(item.market);
			if (existing === undefined || existing < item.l10_hits) entry.markets.set(item.market, item.l10_hits);
		}
	}
	const multiple = [...grouped.values()]
		.filter((entry) => entry.markets.size >= 2)
		.sort((a, b) => b.markets.size - a.markets.size || a.player.localeCompare(b.player))
		.slice(0, 12);
	if (!multiple.length) {
		return <Muted>No screened player appears in more than one of the four historical markets.</Muted>;
	}
	return (
		<>
			<Muted>
				Each entry independently met the 6/10 threshold for at least two event markets. These do not measure same-game
				joint probability or parlay correlation.
			</Muted>
			<div className="mt-2 grid grid-cols-[repeat(auto-fit,minmax(225px,1fr))] gap-2">
				{multiple.map((entry) => (
					<div key={`${entry.team}:${entry.player}`} className="rounded-lg border bg-background/40 p-3">
						<strong>{entry.player}</strong>{" "}
						<Badge variant="secondary" className="rounded-md">
							{entry.team}
						</Badge>
						<p className="mt-1 text-xs text-muted-foreground">
							{[...entry.markets].map(([key, hits]) => `${CROSSMARKET_LABELS[key] ?? key} ${hits}/10`).join(" · ")}
						</p>
					</div>
				))}
			</div>
		</>
	);
}

/** Screened player candidates for the selected matchup: table, filters and the selected candidate's evidence. */
export function PlayerIntelSection({
	feed,
	game,
	filters,
	onFilters,
}: {
	feed: MatchupFeed;
	game: MatchupGame;
	filters: PlayerFilters;
	onFilters: (patch: Partial<PlayerFilters>, options?: { replace?: boolean }) => void;
}) {
	const { away, home } = game.game;
	const team = filters.team === away || filters.team === home ? filters.team : "both";
	const rows = (team === "both" ? [away, home] : [team])
		.flatMap((code) => teamCandidates(game.player_opportunities?.[code] ?? [], filters))
		.sort(comparator(filters.sort));
	const [chosen, setChosen] = useState<string | null>(null);
	const selected = rows.find((player) => playerKey(player) === chosen) ?? rows[0];
	return (
		<ResearchSection
			id="section-player-intelligence"
			size="md"
			title="Players worth a look"
			description={`Hit the mark in at least ${filters.playerMin} of their last 10 games. Pick a player to see why they're here.`}
		>
			<div id="report" className="flex flex-col gap-5">
				<fieldset className="flex min-w-0 flex-wrap items-center gap-3">
					<legend className="sr-only">Player candidate filters</legend>
					<SegmentedControl
						label="Player market"
						value={filters.market}
						options={PLAYER_MARKET_TABS}
						onChange={(market: MarketFilter) => onFilters({ market })}
					/>
					<div className="inline-flex items-center gap-2">
						<Label className="text-[13px] font-normal text-soft-foreground" htmlFor="player-team">
							Team
						</Label>
						<Select value={team} onValueChange={(value) => onFilters({ team: value })}>
							<SelectTrigger id="player-team" className="min-h-11 bg-card dark:bg-card">
								<SelectValue>{team === "both" ? "Both teams" : team}</SelectValue>
							</SelectTrigger>
							<SelectContent>
								<SelectItem value="both">Both teams</SelectItem>
								<SelectItem value={away}>{away}</SelectItem>
								<SelectItem value={home}>{home}</SelectItem>
							</SelectContent>
						</Select>
					</div>
					<MinimumSelect
						id="player-minimum"
						value={filters.playerMin}
						onChange={(playerMin) => onFilters({ playerMin })}
					/>
					<div className="inline-flex items-center gap-2">
						<Label className="text-[13px] font-normal text-soft-foreground" htmlFor="player-sort">
							Sort
						</Label>
						<Select value={filters.sort} onValueChange={(value) => onFilters({ sort: value as SlateSearch["sort"] })}>
							<SelectTrigger id="player-sort" className="min-h-11 bg-card dark:bg-card">
								<SelectValue>{SORT_LABELS[filters.sort]}</SelectValue>
							</SelectTrigger>
							<SelectContent>
								{(Object.keys(SORT_LABELS) as SlateSearch["sort"][]).map((key) => (
									<SelectItem key={key} value={key}>
										{SORT_LABELS[key]}
									</SelectItem>
								))}
							</SelectContent>
						</Select>
					</div>
					<Input
						type="search"
						value={filters.q}
						onChange={(event) => onFilters({ q: event.target.value }, { replace: true })}
						aria-label="Search historical player candidates"
						placeholder="Search players"
						className="min-h-11 min-w-40 flex-[1_1_220px] bg-card dark:bg-card"
					/>
					<Button
						type="button"
						variant="secondary"
						className="min-h-11"
						onClick={() => onFilters({ all: !filters.all })}
					>
						{filters.all ? "Show top candidates" : "Show all screened candidates"}
					</Button>
				</fieldset>
				<EvidenceLegend />
				<div className="flex flex-wrap items-start gap-6">
					<div className="min-w-0 flex-[999_1_640px]">
						{rows.length ? (
							<CandidateTable
								feed={feed}
								rows={rows}
								selected={selected ? playerKey(selected) : ""}
								onSelect={setChosen}
							/>
						) : (
							<p className="bg-muted p-3 text-sm text-muted-foreground">
								No candidates met the historical screening threshold for this market.
							</p>
						)}
						<Muted className="mt-3">
							Historical screening: at least 6/10 recorded hits. Evidence tiers compare L10/L5 consistency with opponent
							and team 5v5 rates. Ice time is the official all-situations average for available appearances within the
							last five team games; the small number is the change from the preceding five team games. Opportunity
							momentum (Usage) compares verified recent and prior-window usage and shots. Dated PP1/PP2 and PK1/PK2
							references show historical observed or explicitly projected unit membership with sources; they do not
							establish next-game roles or alter ranking. PK membership alone does not predict blocks. Not a projected
							probability or betting-value ranking.
						</Muted>
					</div>
					{selected ? <CandidateDetail feed={feed} player={selected} /> : null}
				</div>
				<Disclosure summary="Cross-market opportunities · multiple historical thresholds">
					<CrossMarket game={game} />
				</Disclosure>
				<Muted>
					Historical player TOI and 5v5 / 5v4 minutes are observed where source coverage is sufficient; future playing
					time, line combinations, confirmed next-game power-play and penalty-kill units, injuries, goalies and
					sportsbook prices remain unverified. The all-market view shows up to 12 candidates per team; select a market
					for its full shortlist.
				</Muted>
			</div>
		</ResearchSection>
	);
}
