import type { FormGame, MatchupGame } from "@mainer/core/schemas/derived";
import { ArrowRight } from "lucide-react";
import { Chip, FormTokens, InterestBadge, TeamMark, verifiedForm } from "#/components/research/primitives";
import { easternClock, formRecord } from "#/lib/research";
import { cn } from "#/lib/utils";

/** One team line on a game card: logo, side, last-5 form and its record. */
export function TeamFormRow({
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
	const last5 = verifiedForm(form, 5);
	return (
		<div className="flex items-center gap-3">
			<TeamMark code={code} src={logo} />
			<div className="min-w-0 flex-1">
				<div className="text-[15px] font-semibold">{code}</div>
				<div className="text-xs text-muted-foreground">{side}</div>
			</div>
			{last5 ? (
				<>
					<FormTokens items={last5} />
					<span className="w-11 text-right text-[13px] font-semibold tabular-nums">{formRecord(last5)}</span>
				</>
			) : (
				<span className="text-xs text-muted-foreground">L5 unverified or incomplete</span>
			)}
		</div>
	);
}

/** Slate game card: start time, both teams' L5 form, the stored review-interest reason and signal. */
export function GameCard({
	game,
	leads,
	onOpen,
}: {
	game: MatchupGame;
	/** Shortlist leads from this game. */
	leads: number;
	onOpen: () => void;
}) {
	const { away, home, start_utc } = game.game;
	const reason = game.review_interest?.reasons?.[0];
	const strong = game.review_interest?.level === "strong";
	return (
		<article
			aria-label={`${away} at ${home}`}
			className="flex flex-col gap-4 border bg-card p-5"
			data-game-id={game.game.id}
		>
			<p className="text-sm text-muted-foreground">
				<strong className="font-semibold text-foreground tabular-nums">{easternClock(start_utc)}</strong> ET
			</p>
			<div className="flex flex-col gap-2.5">
				<TeamFormRow code={away} logo={game.team_logos?.away} side="Away" form={game.last10_form?.away} />
				<TeamFormRow code={home} logo={game.team_logos?.home} side="Home" form={game.last10_form?.home} />
			</div>
			<p className="border-t border-rule pt-3.5 text-[15px] leading-snug text-foreground/90">
				{reason ?? <span className="text-muted-foreground">No review-interest reason recorded.</span>}
			</p>
			<div className="flex flex-wrap gap-2">
				<InterestBadge interest={game.review_interest} />
				<Chip>
					{leads} player {leads === 1 ? "lead" : "leads"}
				</Chip>
			</div>
			<button
				type="button"
				onClick={onOpen}
				className={cn(
					"mt-auto inline-flex min-h-11 items-center justify-between px-3.5 text-sm font-semibold outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50",
					strong ? "bg-primary text-primary-foreground hover:bg-primary/90" : "bg-secondary hover:bg-accent",
				)}
			>
				Open matchup
				<ArrowRight aria-hidden="true" className="size-4" />
			</button>
		</article>
	);
}
