import type { MatchupGame, RollingTeam } from "@mainer/core/schemas/derived";
import { Disclosure, Meter, Muted, ResearchSection } from "#/components/research/primitives";
import { ALL_PRESSURE_METRICS, fixed, isNum, PROTECTED_METRICS, verifiedRate } from "#/lib/research";

function Panel({ children }: { children: React.ReactNode }) {
	return <div className="min-w-0 border bg-card p-5">{children}</div>;
}

function PressureCard({ team, code, window }: { team: RollingTeam | null | undefined; code: string; window: 5 | 10 }) {
	const data = window === 5 ? team?.l5 : team?.l10;
	if (!data || !data.complete || !data.metrics) {
		return (
			<Panel>
				<strong className="text-base font-bold">{code}</strong>
				<p className="mt-1 text-sm text-warning-foreground">
					L{window} official all-situations boxscore coverage unavailable (
					{isNum(data?.covered) ? `${data.covered}/${window} verified` : "verified game count unavailable"}). No rolling
					values inferred.
				</p>
			</Panel>
		);
	}
	const metrics = data.metrics;
	return (
		<Panel>
			<strong className="text-base font-bold">
				{code} · L{window}
			</strong>
			<Muted>Official NHL skater boxscores, all situations</Muted>
			{ALL_PRESSURE_METRICS.map(([key, label, max, conceded]) => (
				<Meter
					key={key}
					label={label}
					ariaLabel={`${label} ${code} L${window}`}
					value={verifiedRate(metrics, key)}
					max={max}
					digits={1}
					tone={conceded ? "against" : "for"}
				/>
			))}
		</Panel>
	);
}

function FiveOnFiveCard({
	team,
	code,
	window,
}: {
	team: MatchupGame["away_team"] | undefined;
	code: string;
	window: 5 | 10;
}) {
	const data = window === 5 ? team?.l5 : team?.l10;
	if (!data) {
		return (
			<Panel>
				<strong className="text-base font-bold">{code}</strong>
				<p className="mt-1 text-sm text-warning-foreground">L{window} 5v5 coverage unavailable</p>
			</Panel>
		);
	}
	return (
		<Panel>
			<strong className="text-base font-bold">
				{code} · L{window}
			</strong>
			<Muted>Verified 5-on-5 event rates, per 60</Muted>
			{PROTECTED_METRICS.map(([key, label]) => (
				<div key={key} className="mt-2 flex justify-between gap-2 text-xs">
					<span className="text-muted-foreground">{label}</span>
					<strong className="tabular-nums">{fixed(verifiedRate(data, key), 2)}</strong>
				</div>
			))}
		</Panel>
	);
}

/** Section 9: official all-situations rolling pressure, with 5v5 context kept separate. */
export function PressureSection({ game }: { game: MatchupGame }) {
	const { away, home } = game.game;
	const pressure = game.all_situations_pressure;
	return (
		<ResearchSection
			id="recent-tactical-pressure"
			size="md"
			title="Recent tactical pressure"
			description="Official all-situations L5/L10 boxscore rates, separately from MoneyPuck 5v5 context. Missing source verification never becomes zero."
		>
			<div id="protected-pressure" className="grid gap-3">
				{([5, 10] as const).map((window) => (
					<Disclosure
						key={window}
						defaultOpen={window === 5}
						summary={`Last ${window} games · all-situations pressure`}
					>
						<div className="grid gap-4 md:grid-cols-2">
							<PressureCard team={pressure?.away} code={away} window={window} />
							<PressureCard team={pressure?.home} code={home} window={window} />
						</div>
					</Disclosure>
				))}
				<Muted>
					NHL official gamecenter skater-boxscore sums: all situations, verified against reported team SOG; no
					substitution of missing games. Yellow bars show production, grey bars show events against. Longer grey bars do
					not mean better defense.
				</Muted>
				<Disclosure summary="5v5 tactical context · L5 / L10">
					<div className="grid gap-4 md:grid-cols-2">
						<FiveOnFiveCard team={game.away_team} code={away} window={5} />
						<FiveOnFiveCard team={game.home_team} code={home} window={5} />
						<FiveOnFiveCard team={game.away_team} code={away} window={10} />
						<FiveOnFiveCard team={game.home_team} code={home} window={10} />
					</div>
				</Disclosure>
			</div>
		</ResearchSection>
	);
}
