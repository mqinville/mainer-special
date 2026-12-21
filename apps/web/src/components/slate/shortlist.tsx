import type { Market, MatchupFeed } from "@mainer/core/schemas/derived";
import { MomentumBadge, ResearchSection, TierIcon } from "#/components/research/primitives";
import { Badge } from "#/components/ui/badge";
import { Button } from "#/components/ui/button";
import { Label } from "#/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "#/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "#/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "#/components/ui/tabs";
import { isNum, L10_MINIMUMS, type MarketFilter, marketLabel, SHORTLIST_MARKET_TABS } from "#/lib/research";

/** Section 3: slate-wide research leads, filtered by event market and historical L10 minimum. */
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
			title="Daily research shortlist"
			aside={
				feed.games.length ? (
					<Badge variant="secondary">
						{filtered.length} / {all.length} candidates
					</Badge>
				) : null
			}
		>
			{!feed.games.length ? (
				<p className="text-sm text-muted-foreground">No games on this slate, so no shortlist candidates.</p>
			) : (
				<div id="shortlist">
					<p className="text-xs text-muted-foreground">
						Slate-wide research leads. The event buttons filter observed candidates; the threshold controls historical
						L10 hits, not sportsbook lines.
					</p>
					<Tabs value={market} onValueChange={(value) => onMarket(value as MarketFilter)} className="mt-2">
						<div className="flex flex-wrap items-center gap-3">
							<TabsList aria-label="Shortlist research event">
								{SHORTLIST_MARKET_TABS.map(([key, label]) => (
									<TabsTrigger key={key} value={key}>
										{label}
									</TabsTrigger>
								))}
							</TabsList>
							<div className="flex items-center gap-2">
								<Label htmlFor="shortlist-minimum" className="text-xs text-muted-foreground">
									L10 minimum
								</Label>
								<Select value={String(minimum)} onValueChange={(value) => onMinimum(Number(value))}>
									<SelectTrigger id="shortlist-minimum" size="sm" aria-label="Minimum historical L10 hits">
										<SelectValue>{minimum}/10</SelectValue>
									</SelectTrigger>
									<SelectContent>
										{L10_MINIMUMS.map((n) => (
											<SelectItem key={n} value={String(n)}>
												{n}/10
											</SelectItem>
										))}
									</SelectContent>
								</Select>
							</div>
						</div>
						<TabsContent value={market}>
							{rows.length ? (
								<Table className="mt-2 min-w-[650px] text-xs">
									<TableHeader>
										<TableRow>
											<TableHead>Player</TableHead>
											<TableHead>Matchup</TableHead>
											<TableHead>Event</TableHead>
											<TableHead>L10</TableHead>
											<TableHead>L5</TableHead>
											<TableHead>Opp.</TableHead>
											<TableHead>Momentum</TableHead>
											<TableHead>Details</TableHead>
										</TableRow>
									</TableHeader>
									<TableBody>
										{rows.map((pick) => (
											<TableRow
												key={`${pick.game_id}:${pick.team}:${pick.source_player_id ?? pick.player}:${pick.market}`}
											>
												<TableCell>
													<div className="flex items-center gap-2 font-semibold">
														<TierIcon tier={pick.evidence_tier} />
														<span>{pick.player}</span>
													</div>
												</TableCell>
												<TableCell>
													{pick.away} @ {pick.home}
												</TableCell>
												<TableCell>
													<Badge variant="outline" className="rounded-md">
														{marketLabel(pick.market)}
													</Badge>
												</TableCell>
												<TableCell className="tabular-nums">
													{pick.l10_hits}/{pick.l10_games}
												</TableCell>
												<TableCell className="tabular-nums">
													{isNum(pick.l5_hits) ? `${pick.l5_hits}/${pick.l5_games}` : "—"}
												</TableCell>
												<TableCell className="tabular-nums">
													{isNum(pick.opponent_percentile) ? `P${pick.opponent_percentile.toFixed(0)}` : "—"}
												</TableCell>
												<TableCell>
													<MomentumBadge level={pick.momentum} />
												</TableCell>
												<TableCell>
													<Button
														type="button"
														size="sm"
														variant="secondary"
														onClick={() => onInspect(pick.game_id, pick.market)}
													>
														Inspect matchup
													</Button>
												</TableCell>
											</TableRow>
										))}
									</TableBody>
								</Table>
							) : (
								<p className="mt-2 rounded-md bg-muted/40 p-3 text-sm text-muted-foreground">
									No eligible historical shortlist candidates for this filter. No additional candidates inferred.
								</p>
							)}
						</TabsContent>
					</Tabs>
					<p className="mt-3 text-xs text-muted-foreground">
						Selected prospectively: evidence tier, opportunity momentum and observed consistency; max 8, max 2 per game,
						max 3 per market, once per player. Not probabilities or betting recommendations.
					</p>
				</div>
			)}
		</ResearchSection>
	);
}
