import type {
	DeploymentUsage,
	Market,
	MatchupFeed,
	MatchupGame,
	PlayerOpportunity,
} from "@mainer/core/schemas/derived";
import type { ReactNode } from "react";
import {
	Disclosure,
	EvidenceLegend,
	ExternalLink,
	MomentumBadge,
	MomentumReadout,
	Muted,
	ResearchSection,
	TierIcon,
} from "#/components/research/primitives";
import { Badge } from "#/components/ui/badge";
import { Button } from "#/components/ui/button";
import { Input } from "#/components/ui/input";
import { Label } from "#/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "#/components/ui/select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "#/components/ui/tabs";
import { type PlayerUnit, specialTeamsForPlayer } from "#/lib/lineups";
import {
	CROSSMARKET_LABELS,
	isNum,
	L10_MINIMUMS,
	type MarketFilter,
	marketLabel,
	PLAYER_MARKET_TABS,
	signed,
} from "#/lib/research";
import type { SlateSearch } from "#/lib/search";

export type PlayerFilters = Pick<SlateSearch, "market" | "team" | "playerMin" | "sort" | "q" | "all">;

const SORT_LABELS: Record<SlateSearch["sort"], string> = { l10: "Highest L10", l5: "Highest L5", name: "Name" };

function DeploymentCell({ info }: { info: DeploymentUsage | null }) {
	if (!info || info.recent_5_team_games_appearances < 3 || !isNum(info.avg_toi_last5_team_games_min)) {
		return (
			<span className="text-muted-foreground" title="Insufficient verified official TOI coverage">
				—
			</span>
		);
	}
	const delta = info.toi_recent_change_min;
	return (
		<>
			<span title="Official NHL all-situations average TOI across player appearances in the last 5 team games">
				{info.avg_toi_last5_team_games_min.toFixed(1)}m
			</span>
			{isNum(delta) ? (
				<div
					className="text-[11px] font-normal text-muted-foreground"
					title="Change versus the prior five team games, requiring at least 3 appearances in each period"
				>
					{signed(delta, 1)}m
				</div>
			) : (
				<div
					className="text-[11px] font-normal text-muted-foreground"
					title="Insufficient prior game appearances for a reliable comparison"
				>
					{info.recent_5_team_games_appearances}/5 played
				</div>
			)}
		</>
	);
}

function SituationCell({ info }: { info: DeploymentUsage | null }) {
	if (!info || !isNum(info.avg_5v5_toi_last5_min) || !isNum(info.avg_pp_5v4_toi_last5_min)) {
		return (
			<span
				className="text-muted-foreground"
				title="Situational time on ice unavailable or insufficient verified coverage"
			>
				—
			</span>
		);
	}
	return (
		<span title="MoneyPuck observed per-appearance average 5v5 time on ice / 5v4 power-play time on ice, from recent team-game window">
			{info.avg_5v5_toi_last5_min.toFixed(1)} / {info.avg_pp_5v4_toi_last5_min.toFixed(1)}m
		</span>
	);
}

function Metric({ label, description, children }: { label: string; description: string; children: ReactNode }) {
	return (
		<div className="min-w-0 rounded-md border bg-background/50 px-1.5 py-1.5" title={description}>
			<div className="text-[10px] tracking-wide whitespace-nowrap text-muted-foreground uppercase">{label}</div>
			<div className="mt-0.5 text-sm font-bold tabular-nums">{children}</div>
		</div>
	);
}

function UnitChips({ units }: { units: PlayerUnit[] }) {
	if (!units.length) return <span className="text-muted-foreground">PP / PK role not verified</span>;
	return (
		<>
			{units.map((unit) => (
				<span
					key={unit.key}
					className="inline-block rounded border px-1.5 py-0.5"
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
	return <li className="text-amber-300">{children}</li>;
}

function CandidateDetails({ player, units }: { player: PlayerOpportunity; units: PlayerUnit[] }) {
	const screen = player.screening;
	const momentum = player.opportunity_momentum;
	const usage = player.deployment;
	return (
		<Disclosure summary="Why this candidate?" className="mt-2 border-t pt-2 text-xs">
			<ul className="list-disc space-y-0.5 pl-4">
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
						Official all-situations TOI: {Number(usage.avg_toi_last5_team_games_min).toFixed(1)} min over{" "}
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
						Verified situation split (recent player appearances): 5v5 {usage.avg_5v5_toi_last5_min.toFixed(1)} min;
						power play (5v4) {usage.avg_pp_5v4_toi_last5_min.toFixed(1)} min per game (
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
						. See dated source links on the player card. This is not a confirmed next-game role.
					</li>
				) : (
					<Caution>
						No exact-name, dated PP/PK unit match verified for this player; absence from listed units does not prove
						zero special-teams time.
					</Caution>
				)}
				{(screen?.cautions ?? []).map((line) => (
					<Caution key={line}>{line}</Caution>
				))}
			</ul>
			<Muted className="mt-1">
				Situational TOI is sourced separately from MoneyPuck and refers only to 5v5 and 5v4, not all forms of
				even-strength or special-teams play. Ice time does not verify line assignments. Individual historical
				consistency and team 5v5 context are not a projected player hit rate or betting edge.
			</Muted>
		</Disclosure>
	);
}

function PlayerCard({ feed, player, teamCode }: { feed: MatchupFeed; player: PlayerOpportunity; teamCode: string }) {
	const units = specialTeamsForPlayer(feed, player, teamCode);
	const percentile = isNum(player.opponent_league_percentile)
		? `P${player.opponent_league_percentile.toFixed(0)}`
		: "N/A";
	return (
		<li className="min-w-0 rounded-lg border bg-background/40 p-3 hover:border-sky-800">
			<div className="mb-2 flex min-w-0 items-center justify-between gap-2">
				<div className="flex min-w-0 items-center gap-2 font-semibold">
					<TierIcon tier={player.screening?.tier} />
					<span>{player.player}</span>
				</div>
				<Badge variant="outline" className="rounded-md">
					{marketLabel(player.market)}
				</Badge>
			</div>
			<div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4">
				<Metric label="L10" description="Observed hits in last 10 recorded games">
					{player.l10_hits}/{player.l10_games}
				</Metric>
				<Metric label="L5" description="Observed hits in last 5 recorded games">
					{player.l5_hits === null ? "—" : `${player.l5_hits}/${player.l5_games}`}
				</Metric>
				<Metric
					label="Total TOI"
					description="Official NHL all-situations average in last 5 team games, with change versus previous five"
				>
					<DeploymentCell info={player.deployment} />
				</Metric>
				<Metric label="5v5 / PP" description="MoneyPuck 5v5 and 5v4 average minutes per player appearance">
					<SituationCell info={player.deployment} />
				</Metric>
			</div>
			<div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-[11px] text-muted-foreground">
				<span title="Opponent recent team 5v5 defensive metric and league percentile">
					Opponent context: {player.opponent_5v5_column} · {percentile}
				</span>
				<MomentumBadge level={player.opportunity_momentum?.level} method={player.opportunity_momentum?.method} />
			</div>
			<div className="mt-2 flex flex-wrap gap-1.5 text-[11px]">
				<UnitChips units={units} />
			</div>
			<MomentumReadout momentum={player.opportunity_momentum} />
			<CandidateDetails player={player} units={units} />
		</li>
	);
}

function Roster({
	feed,
	items,
	teamCode,
	filters,
}: {
	feed: MatchupFeed;
	items: PlayerOpportunity[];
	teamCode: string;
	filters: PlayerFilters;
}) {
	const search = filters.q.toLowerCase();
	const ordered = items
		.filter(
			(player) =>
				(filters.market === "all" || player.market === filters.market) &&
				player.l10_hits >= filters.playerMin &&
				(search === "" || player.player.toLowerCase().includes(search)),
		)
		.sort((a, b) =>
			filters.sort === "name"
				? a.player.localeCompare(b.player)
				: filters.sort === "l5"
					? (b.l5_hits ?? -1) - (a.l5_hits ?? -1) || b.l10_hits - a.l10_hits
					: b.l10_hits - a.l10_hits || (b.l5_hits ?? -1) - (a.l5_hits ?? -1),
		);
	const shown = filters.all || filters.market !== "all" ? ordered : ordered.slice(0, 12);
	if (!shown.length) {
		return (
			<p className="text-sm text-muted-foreground">
				No candidates met the historical screening threshold for this market.
			</p>
		);
	}
	return (
		<ul className="grid gap-2">
			{shown.map((player) => (
				<PlayerCard
					key={`${player.source_player_id}:${player.market}`}
					feed={feed}
					player={player}
					teamCode={teamCode}
				/>
			))}
		</ul>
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

/** Section 8: screened player candidates for the selected matchup. */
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
	return (
		<ResearchSection id="section-player-intelligence" title="Player opportunity intelligence">
			<div id="report">
				<Muted>
					Historical screening: at least 6/10 recorded hits. Evidence tiers compare L10/L5 consistency with opponent and
					team 5v5 rates. TOI L5 is official all-situations average for available appearances within the last five team
					games; changes compare with the preceding five team games. 5v5 / PP shows MoneyPuck 5v5 and 5v4 minutes, never
					inferred from total TOI. Opportunity Momentum compares verified recent and prior-window usage and shots. Dated
					PP1/PP2 and PK1/PK2 chips show historical observed or explicitly projected unit membership with sources; they
					do not establish next-game roles or alter ranking. PK membership alone does not predict blocks. Not a
					projected probability or betting-value ranking.
				</Muted>
				<Tabs
					value={filters.market}
					onValueChange={(value) => onFilters({ market: value as MarketFilter })}
					className="mt-3"
				>
					<div className="flex flex-wrap items-center gap-2">
						<span className="text-xs text-muted-foreground">Market</span>
						<TabsList aria-label="Player market">
							{PLAYER_MARKET_TABS.map(([key, label]) => (
								<TabsTrigger key={key} value={key}>
									{label}
								</TabsTrigger>
							))}
						</TabsList>
					</div>
					<fieldset className="my-3 flex min-w-0 flex-wrap items-center gap-2">
						<legend className="sr-only">Player candidate filters</legend>
						<Label className="text-xs text-muted-foreground" htmlFor="player-team">
							Team
						</Label>
						<Select value={team} onValueChange={(value) => onFilters({ team: value })}>
							<SelectTrigger id="player-team" size="sm">
								<SelectValue>{team === "both" ? "Both teams" : team}</SelectValue>
							</SelectTrigger>
							<SelectContent>
								<SelectItem value="both">Both teams</SelectItem>
								<SelectItem value={away}>{away}</SelectItem>
								<SelectItem value={home}>{home}</SelectItem>
							</SelectContent>
						</Select>
						<Label className="text-xs text-muted-foreground" htmlFor="player-minimum">
							L10 minimum
						</Label>
						<Select
							value={String(filters.playerMin)}
							onValueChange={(value) => onFilters({ playerMin: Number(value) })}
						>
							<SelectTrigger id="player-minimum" size="sm">
								<SelectValue>{filters.playerMin}/10</SelectValue>
							</SelectTrigger>
							<SelectContent>
								{L10_MINIMUMS.map((n) => (
									<SelectItem key={n} value={String(n)}>
										{n}/10
									</SelectItem>
								))}
							</SelectContent>
						</Select>
						<Label className="text-xs text-muted-foreground" htmlFor="player-sort">
							Sort
						</Label>
						<Select value={filters.sort} onValueChange={(value) => onFilters({ sort: value as SlateSearch["sort"] })}>
							<SelectTrigger id="player-sort" size="sm">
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
						<Input
							type="search"
							value={filters.q}
							onChange={(event) => onFilters({ q: event.target.value }, { replace: true })}
							aria-label="Search historical player candidates"
							placeholder="Search players…"
							className="h-8 min-w-32 flex-1"
						/>
						<Button type="button" size="sm" variant="secondary" onClick={() => onFilters({ all: !filters.all })}>
							{filters.all ? "Show top candidates" : "Show all screened candidates"}
						</Button>
					</fieldset>
					<EvidenceLegend />
					<TabsContent value={filters.market}>
						<div className="grid gap-4 md:grid-cols-2">
							{team === "both" || team === away ? (
								<div>
									<h3 className="mb-2 text-sm font-semibold">{away} players</h3>
									<Roster
										feed={feed}
										items={game.player_opportunities?.[away] ?? []}
										teamCode={away}
										filters={filters}
									/>
								</div>
							) : null}
							{team === "both" || team === home ? (
								<div>
									<h3 className="mb-2 text-sm font-semibold">{home} players</h3>
									<Roster
										feed={feed}
										items={game.player_opportunities?.[home] ?? []}
										teamCode={home}
										filters={filters}
									/>
								</div>
							) : null}
						</div>
					</TabsContent>
				</Tabs>
				<Disclosure summary="Cross-market opportunities · multiple historical thresholds" className="mt-3">
					<CrossMarket game={game} />
				</Disclosure>
				<Muted className="mt-3">
					Historical player TOI and 5v5 / 5v4 minutes are observed where source coverage is sufficient; future playing
					time, line combinations, confirmed next-game power-play and penalty-kill units, injuries, goalies and
					sportsbook prices remain unverified. The all-market view shows up to 12 candidates per team; select a market
					for its full shortlist.
				</Muted>
			</div>
		</ResearchSection>
	);
}
