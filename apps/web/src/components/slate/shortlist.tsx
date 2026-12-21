import type { Market, MatchupFeed } from "@mainer/core/schemas/derived";
import {
	HitTicks,
	Muted,
	ResearchSection,
	SegmentedControl,
	TierIcon,
	TrendLabel,
} from "#/components/research/primitives";
import { Badge } from "#/components/ui/badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "#/components/ui/table";
import { isNum, type MarketFilter, marketLabel, SHORTLIST_MARKET_TABS } from "#/lib/research";
import { MinimumSelect } from "./minimum-select";

/** Slate-wide research leads (the daily shortlist), filtered by event market and historical L10 minimum. */
export function ShortlistSection({
	feed,
	market,
	minimum,
	onMarket,
	onMinimum,
	onInspect,
}: {
	feed: MatchupFeed;
	market: MarketFilter;
	minimum: number;
	onMarket: (market: MarketFilter) => void;
	onMinimum: (minimum: number) => void;
	onInspect: (gameId: string, market: Market) => void;
}) {
	const all = feed.slate_shortlist ?? [];
	const filtered = all.filter((pick) => (market === "all" || pick.market === market) && pick.l10_hits >= minimum);
	const rows = filtered.filter((pick) => feed.games[pick.game_index]?.game.id === pick.game_id);
	return (
		<ResearchSection
			id="section-shortlist"
			title="Player leads across the slate"
			description="Players who hit these marks in most of their recent games. How often it happened, not the odds it happens tonight."
			aside={
				feed.games.length ? (
					<div className="flex flex-wrap items-center gap-3">
						<SegmentedControl
							label="Shortlist research event"
							value={market}
							options={SHORTLIST_MARKET_TABS}
							onChange={onMarket}
						/>
						<MinimumSelect id="shortlist-minimum" value={minimum} onChange={onMinimum} />
						<Badge variant="secondary" className="px-2.5 py-1">
							{filtered.length} / {all.length} candidates
						</Badge>
					</div>
				) : null
			}
		>
			{!feed.games.length ? (
				<p className="text-sm text-muted-foreground">No games on this slate, so no shortlist candidates.</p>
			) : (
				<div id="shortlist" className="flex flex-col gap-3">
					{rows.length ? (
						<Table className="min-w-[760px]">
							<TableHeader>
								<TableRow className="border-rule hover:bg-transparent">
									<TableHead className="w-[26%] pl-0 text-xs font-semibold text-muted-foreground">Player</TableHead>
									<TableHead className="text-xs font-semibold text-muted-foreground">Game</TableHead>
									<TableHead className="text-xs font-semibold text-muted-foreground">Mark</TableHead>
									<TableHead className="text-xs font-semibold text-muted-foreground">Last 10 games</TableHead>
									<TableHead className="text-xs font-semibold text-muted-foreground">Last 5</TableHead>
									<TableHead
										className="text-xs font-semibold text-muted-foreground"
										title="Opponent's recent 5v5 defensive event rate, league percentile"
									>
										Opponent
									</TableHead>
									<TableHead className="text-xs font-semibold text-muted-foreground">Usage trend</TableHead>
								</TableRow>
							</TableHeader>
							<TableBody>
								{rows.map((pick) => (
									<TableRow
										key={`${pick.game_id}:${pick.team}:${pick.source_player_id ?? pick.player}:${pick.market}`}
										className="border-rule"
									>
										<TableHead scope="row" className="h-auto py-3 pl-0">
											<div className="flex items-center gap-2">
												<TierIcon tier={pick.evidence_tier} />
												<button
													type="button"
													onClick={() => onInspect(pick.game_id, pick.market)}
													title="Inspect in the matchup's players"
													className="text-left font-semibold text-foreground outline-none hover:text-brand focus-visible:ring-[3px] focus-visible:ring-ring/50"
												>
													{pick.player}
												</button>
											</div>
										</TableHead>
										<TableCell className="py-3 text-soft-foreground">
											{pick.away} @ {pick.home}
										</TableCell>
										<TableCell className="py-3">{marketLabel(pick.market)}</TableCell>
										<TableCell className="py-3">
											<HitTicks hits={pick.l10_hits} games={pick.l10_games} />
										</TableCell>
										<TableCell className="py-3 tabular-nums">
											{isNum(pick.l5_hits) ? `${pick.l5_hits}/${pick.l5_games}` : "—"}
										</TableCell>
										<TableCell className="py-3 tabular-nums">
											{isNum(pick.opponent_percentile) ? `P${pick.opponent_percentile.toFixed(0)}` : "—"}
										</TableCell>
										<TableCell className="py-3">
											<TrendLabel level={pick.momentum} />
										</TableCell>
									</TableRow>
								))}
							</TableBody>
						</Table>
					) : (
						<p className="bg-muted p-3 text-sm text-muted-foreground">
							No eligible historical shortlist candidates for this filter. No additional candidates inferred.
						</p>
					)}
					<Muted>
						Selected prospectively: evidence tier, opportunity momentum and observed consistency; max 8, max 2 per game,
						max 3 per market, once per player. The threshold controls historical L10 hits, not sportsbook lines. Not
						probabilities or betting recommendations.
					</Muted>
				</div>
			)}
		</ResearchSection>
	);
}
