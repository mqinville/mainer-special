import type { FormGame, MatchupGame } from "@mainer/core/schemas/derived";
import { Caveat, Chip, FormTokens, InterestBadge, TeamMark, verifiedForm } from "#/components/research/primitives";
import { easternClock, easternTime, formRecord } from "#/lib/research";
import { cn } from "#/lib/utils";

function HeroTeam({
	code,
	logo,
	side,
	form,
}: {
	code: string;
	logo: string | null | undefined;
	side: "Away" | "Home";
	form: FormGame[] | null | undefined;
}) {
	const last10 = verifiedForm(form, 10);
	const home = side === "Home";
	return (
		<div className={cn("flex flex-col gap-3", home && "items-end text-right")}>
			<div className={cn("flex items-center gap-3.5", home && "flex-row-reverse")}>
				<TeamMark code={code} src={logo} size="lg" />
				<div>
					<p className="text-[32px] leading-tight font-bold tracking-tight">{code}</p>
					<p className="text-[13px] text-muted-foreground">
						{side} ·{" "}
						{last10 ? (
							<>
								<span className="tabular-nums">{formRecord(last10)}</span> in last 10
							</>
						) : (
							"L10 unverified or incomplete"
						)}
					</p>
				</div>
			</div>
			{last10 ? <FormTokens items={last10} size="md" className={cn(home && "justify-end")} /> : null}
		</div>
	);
}

/** Matchup header: both teams with verified L10 form, start time, venue, game state and review interest. */
export function MatchupHero({ game }: { game: MatchupGame }) {
	const g = game.game;
	return (
		<section id="section-selected-matchup" aria-labelledby="matchup-title" className="flex flex-col gap-3">
			<h1 id="matchup-title" className="sr-only">
				{g.away} at {g.home}
			</h1>
			<div id="match-form" className="grid items-center gap-6 border bg-card px-8 py-7 md:grid-cols-3">
				<HeroTeam code={g.away} logo={game.team_logos?.away} side="Away" form={game.last10_form?.away} />
				<div className="flex flex-col items-center gap-1 text-center">
					<span className="text-[28px] font-bold tracking-tight tabular-nums">{easternClock(g.start_utc)}</span>
					<span className="text-[13px] text-muted-foreground">
						{easternTime(g.start_utc)} ET · {g.venue || "Venue unavailable"}
					</span>
					<div className="mt-1.5 flex flex-wrap justify-center gap-2">
						<InterestBadge interest={game.review_interest} />
						<Chip title="Official NHL game state">{g.game_state}</Chip>
					</div>
				</div>
				<HeroTeam code={g.home} logo={game.team_logos?.home} side="Home" form={game.last10_form?.home} />
			</div>
			{game.data_status === "ready" ? null : (
				<Caveat>Team data is stale or incomplete; player screening suppressed.</Caveat>
			)}
		</section>
	);
}
