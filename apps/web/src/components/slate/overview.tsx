import type { MatchupFeed } from "@mainer/core/schemas/derived";
import { FormStrip, InterestBadge, ResearchSection, TeamLogo } from "#/components/research/primitives";
import { Badge } from "#/components/ui/badge";
import { easternTime } from "#/lib/research";
import { cn } from "#/lib/utils";

/** Section 2: one tile per official game, with logos, L5 form and review interest. */
export function SlateOverview({
	feed,
	selectedId,
	onSelectGame,
	emptyMessage,
}: {
	feed: MatchupFeed;
	selectedId: string | null;
	onSelectGame: (gameId: string) => void;
	emptyMessage: string;
}) {
	return (
		<ResearchSection
			id="section-slate"
			title="Slate overview"
			description="Verified team form · oldest to newest · L5 on tiles, L10 in selected matchup"
			aside={<Badge variant="secondary">{feed.slate_date_eastern} ET</Badge>}
		>
			{feed.games.length ? (
				<fieldset className="grid min-w-0 grid-cols-[repeat(auto-fit,minmax(245px,1fr))] gap-2">
					<legend className="sr-only">Games</legend>
					{feed.games.map((entry) => {
						const active = entry.game.id === selectedId;
						return (
							<button
								key={entry.game.id}
								type="button"
								aria-pressed={active}
								onClick={() => onSelectGame(entry.game.id)}
								className={cn(
									"min-w-0 rounded-lg border bg-background/40 p-3 text-left transition-colors outline-none hover:bg-muted/40 focus-visible:ring-[3px] focus-visible:ring-ring/50",
									active && "border-sky-400 bg-sky-950/40",
								)}
							>
								<div className="mb-1 flex items-center justify-between gap-2">
									<TeamLogo code={entry.game.away} src={entry.team_logos?.away} />
									<span className="text-xs text-muted-foreground">@</span>
									<TeamLogo code={entry.game.home} src={entry.team_logos?.home} road />
								</div>
								<p className="text-xs text-muted-foreground">{easternTime(entry.game.start_utc)} ET</p>
								<FormStrip items={entry.last10_form?.away} code={entry.game.away} count={5} />
								<FormStrip items={entry.last10_form?.home} code={entry.game.home} count={5} />
								<InterestBadge interest={entry.review_interest} className="mt-1.5" />
							</button>
						);
					})}
				</fieldset>
			) : (
				<p className="rounded-md bg-muted/40 p-3 text-sm text-muted-foreground" data-empty-slate="">
					{emptyMessage}
				</p>
			)}
		</ResearchSection>
	);
}
