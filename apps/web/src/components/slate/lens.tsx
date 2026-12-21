import type { MatchupGame } from "@mainer/core/schemas/derived";
import { Meter, ResearchSection } from "#/components/research/primitives";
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
		<div className="min-w-0 border bg-card p-5">
			<h3 className="text-lg font-bold tracking-tight">{code} · 5v5 L5 / L10</h3>
			{!team?.l10 && !team?.l5 ? (
				<p className="mt-1 text-sm text-warning-foreground">Complete L5 and L10 5v5 team windows unavailable.</p>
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
		<ResearchSection
			id="contextual-matchup-lens"
			size="md"
			title="Contextual matchup lens"
			description="Verified 5v5 L5 and L10 with common visual scales. Higher conceded rates indicate more opponent opportunity."
		>
			<div id="protected-lens" className="grid gap-4 md:grid-cols-2">
				<LensPanel team={game.away_team} code={game.game.away} tone="for" />
				<LensPanel team={game.home_team} code={game.game.home} tone="against" />
			</div>
		</ResearchSection>
	);
}
