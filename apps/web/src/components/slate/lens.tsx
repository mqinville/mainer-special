import type { MatchupGame } from "@mainer/core/schemas/derived";
import { Meter, Muted, ResearchSection } from "#/components/research/primitives";
import { PROTECTED_METRICS, verifiedRate } from "#/lib/research";

function LensPanel({
	team,
	code,
	tone,
}: {
	team: MatchupGame["away_team"] | undefined;
	code: string;
	tone: "for" | "against";
}) {
	return (
		<div className="min-w-0 rounded-lg border bg-background/40 p-3">
			<strong className="text-sm">{code} · 5v5 L5 / L10</strong>
			{!team?.l10 && !team?.l5 ? (
				<p className="mt-1 text-sm text-amber-300">Complete L5 and L10 5v5 team windows unavailable.</p>
			) : null}
			{PROTECTED_METRICS.map(([key, label, max]) => (
				<div key={key} className="mt-3">
					<div className="text-xs font-semibold">{label}</div>
					{(["l5", "l10"] as const).map((window) => (
						<Meter
							key={window}
							label={window.toUpperCase()}
							ariaLabel={`${label} ${code} ${window.toUpperCase()}`}
							value={verifiedRate(team?.[window], key)}
							max={max}
							digits={2}
							tone={tone}
						/>
					))}
				</div>
			))}
		</div>
	);
}

/** Section 6: both teams' 5v5 rates on fixed common scales. */
export function MatchupLensSection({ game }: { game: MatchupGame }) {
	return (
		<ResearchSection id="contextual-matchup-lens" title="Team profile · contextual matchup lens">
			<Muted>
				Verified 5v5 L5 and L10 with common visual scales. Higher conceded rates indicate more opponent opportunity.
			</Muted>
			<div id="protected-lens" className="mt-2 grid gap-3 md:grid-cols-2">
				<LensPanel team={game.away_team} code={game.game.away} tone="for" />
				<LensPanel team={game.home_team} code={game.game.home} tone="against" />
			</div>
		</ResearchSection>
	);
}
