import type { Market, MatchupFeed, MatchupGame } from "@mainer/core/schemas/derived";
import { ArrowRight } from "lucide-react";
import type { ReactNode } from "react";
import { MomentumBadge } from "#/components/research/primitives";
import { easternClock, marketLabel } from "#/lib/research";

function TextButton({ onClick, children }: { onClick: () => void; children: ReactNode }) {
	return (
		<button
			type="button"
			onClick={onClick}
			className="inline-flex min-h-11 items-center gap-1.5 self-start text-sm font-semibold text-brand outline-none hover:underline focus-visible:ring-[3px] focus-visible:ring-ring/50"
		>
			{children}
		</button>
	);
}

/** This game's slate shortlist leads, each opening the Players tab on its market. */
export function PlayersToWatch({
	feed,
	game,
	onInspect,
	onAllPlayers,
}: {
	feed: MatchupFeed;
	game: MatchupGame;
	onInspect: (market: Market) => void;
	onAllPlayers: () => void;
}) {
	const leads = (feed.slate_shortlist ?? []).filter(
		(pick) => pick.game_id === game.game.id && feed.games[pick.game_index]?.game.id === pick.game_id,
	);
	return (
		<section aria-labelledby="players-to-watch-title" className="flex flex-col gap-1 border bg-card p-5">
			<h2 id="players-to-watch-title" className="mb-2 text-lg font-bold tracking-tight">
				Players to watch
			</h2>
			{leads.length ? (
				<ul>
					{leads.map((pick) => (
						<li key={`${pick.team}:${pick.source_player_id ?? pick.player}:${pick.market}`}>
							<button
								type="button"
								onClick={() => onInspect(pick.market)}
								className="flex w-full items-center gap-3 border-b border-rule py-2.5 text-left outline-none hover:bg-muted focus-visible:ring-[3px] focus-visible:ring-ring/50"
							>
								<div className="min-w-0 flex-1">
									<div className="text-sm font-semibold">{pick.player}</div>
									<div className="text-xs text-muted-foreground">
										{pick.team} · {marketLabel(pick.market)}
									</div>
								</div>
								<span className="text-sm font-bold tabular-nums">
									{pick.l10_hits}/{pick.l10_games}
								</span>
								<MomentumBadge level={pick.momentum} />
							</button>
						</li>
					))}
				</ul>
			) : (
				<p className="text-sm text-muted-foreground">No slate shortlist leads from this game.</p>
			)}
			<TextButton onClick={onAllPlayers}>
				See all players
				<ArrowRight aria-hidden="true" className="size-4" />
			</TextButton>
		</section>
	);
}

/** Roster-listed goalies from the dated lineup observation; never a starter prediction. */
export function GoaliesOnRoster({ feed, game }: { feed: MatchupFeed; game: MatchupGame }) {
	const data = feed.lineup_profiles;
	const safeDate = data?.as_of === feed.slate_date_eastern;
	const teams = [game.game.away, game.game.home] as const;
	const observed = data?.status === "observed_previous_game";
	return (
		<section aria-labelledby="goalies-title" className="flex flex-col gap-3 border-b border-rule px-1 pt-2 pb-4">
			<h2 id="goalies-title" className="text-lg font-bold tracking-tight">
				Goalies on the roster
			</h2>
			<div className="grid grid-cols-2 gap-3 text-sm">
				{teams.map((code) => {
					const goalies = safeDate ? data?.teams?.[code]?.goalies : undefined;
					return (
						<div key={code} className="flex flex-col gap-1">
							<span className="text-xs font-semibold text-muted-foreground">{code}</span>
							{goalies?.length ? (
								goalies.map((name) => <span key={name}>{name}</span>)
							) : (
								<span className="text-warning-foreground">Not verified</span>
							)}
						</div>
					);
				})}
			</div>
			<p className="text-xs leading-normal text-muted-foreground">
				{observed
					? "Goalies are drawn from the current NHL team roster only, NOT from a starting-goalie prediction."
					: "Goalies appear in NHL.com listing order, not confirmed starting order."}{" "}
				Tonight's starters aren't confirmed.
			</p>
		</section>
	);
}

/** Freshness of the research behind this matchup, with a way to the Sources tab. */
export function AboutThisData({
	feed,
	game,
	generatedAt,
	onSources,
}: {
	feed: MatchupFeed;
	game: MatchupGame;
	generatedAt: string;
	onSources: () => void;
}) {
	const lineups = feed.lineup_profiles;
	const safeDate = lineups?.as_of === feed.slate_date_eastern;
	const observedDates = [game.game.away, game.game.home]
		.map((code) => (safeDate ? lineups?.teams?.[code]?.lineup_evidence?.observed_date : undefined))
		.filter((value): value is string => Boolean(value));
	const coaching = feed.coaching_profiles;
	const coached =
		coaching?.as_of === feed.slate_date_eastern
			? [game.game.away, game.game.home].filter((code) => coaching.teams?.[code])
			: [];
	return (
		<section
			aria-labelledby="about-data-title"
			className="flex flex-col gap-2 px-1 text-[13px] leading-normal text-soft-foreground"
		>
			<h2 id="about-data-title" className="text-sm font-semibold text-foreground">
				About this data
			</h2>
			<p>
				Stats through {feed.historical_games_through || feed.data_snapshot_as_of} · generated{" "}
				{easternClock(generatedAt)} ET
			</p>
			<p>
				{observedDates.length
					? `Lines and power-play units observed ${[...new Set(observedDates)].join(", ")}.`
					: "Lines and power-play units: no dated observation for this matchup."}
			</p>
			<p>
				{coached.length
					? `Coaching notes: verified for ${coached.join(" and ")}.`
					: "Coaching notes: none verified for either team."}
			</p>
			<TextButton onClick={onSources}>Sources and coverage</TextButton>
		</section>
	);
}
