import type { MatchupFeed } from "@mainer/core/schemas/derived";
import { ResearchSection } from "#/components/research/primitives";
import { GameCard } from "./game-card";

/** Shortlist leads per game id (only leads whose game index still matches). */
export function leadCounts(feed: MatchupFeed): Map<string, number> {
	const counts = new Map<string, number>();
	for (const pick of feed.slate_shortlist ?? []) {
		if (feed.games[pick.game_index]?.game.id !== pick.game_id) continue;
		counts.set(pick.game_id, (counts.get(pick.game_id) ?? 0) + 1);
	}
	return counts;
}

/** The slate's games as cards: logos, L5 form, review interest and lead counts. */
export function SlateOverview({
	feed,
	onOpenGame,
	emptyMessage,
}: {
	feed: MatchupFeed;
	onOpenGame: (gameId: string) => void;
	emptyMessage: string;
}) {
	const counts = leadCounts(feed);
	return (
		<ResearchSection
			id="section-slate"
			title="Games"
			description="Verified team form, oldest to newest. Open a matchup for its L10 form, team stats, players and lineups."
		>
			{feed.games.length ? (
				<div className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,330px),1fr))] gap-4">
					{feed.games.map((entry) => (
						<GameCard
							key={entry.game.id}
							game={entry}
							leads={counts.get(entry.game.id) ?? 0}
							onOpen={() => onOpenGame(entry.game.id)}
						/>
					))}
				</div>
			) : (
				<p className="border-y border-rule py-10 text-center text-[15px] text-soft-foreground" data-empty-slate="">
					{emptyMessage}
				</p>
			)}
		</ResearchSection>
	);
}
