import type { MatchupGame, TeamWindow } from "@mainer/core/schemas/derived";
import { Disclosure, FormStrip, Muted, ResearchSection, TeamLogo, Warn } from "#/components/research/primitives";
import { Badge } from "#/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "#/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "#/components/ui/table";
import { easternTime, fixed, PROFILE_ROWS } from "#/lib/research";

type TeamPair = MatchupGame["away_team"];

function TeamProfile({ team, code, label }: { team: TeamPair | undefined; code: string; label: string }) {
	const l10: TeamWindow | null | undefined = team?.l10;
	const l5: TeamWindow | null | undefined = team?.l5;
	return (
		<Card className="gap-2 py-4">
			<CardHeader className="px-4">
				<CardTitle className="text-sm">
					{code} • {label}
				</CardTitle>
			</CardHeader>
			<CardContent className="px-4">
				{!l10 ? (
					<Warn>Incomplete L10 team profile</Warn>
				) : (
					<>
						<Muted>
							L10 {l10.first_date} to {l10.last_date}
						</Muted>
						<Table className="text-xs">
							<TableHeader>
								<TableRow>
									<TableHead>5v5 stat</TableHead>
									<TableHead>L5</TableHead>
									<TableHead>L10</TableHead>
								</TableRow>
							</TableHeader>
							<TableBody>
								{PROFILE_ROWS.map(([name, key]) => (
									<TableRow key={key}>
										<TableCell>{name}</TableCell>
										<TableCell className="tabular-nums">{fixed(l5?.[key], 2)}</TableCell>
										<TableCell className="tabular-nums">{fixed(l10[key], 2)}</TableCell>
									</TableRow>
								))}
							</TableBody>
						</Table>
					</>
				)}
			</CardContent>
		</Card>
	);
}

/** Section 4: the selected matchup's L10 team form and supporting 5v5 tables. */
export function SelectedMatchupSection({ game }: { game: MatchupGame }) {
	const g = game.game;
	const assessment = game.matchup_assessment ?? { status: "insufficient_data", lean: null, notes: [] };
	const signals = [
		...(game.tactical_signals?.away_attacking_home ?? []).map((text) => `${g.away}: ${text}`),
		...(game.tactical_signals?.home_attacking_away ?? []).map((text) => `${g.home}: ${text}`),
	];
	return (
		<ResearchSection id="section-selected-matchup" title="Selected matchup · team form">
			<div id="match-form">
				<div className="mb-1.5 flex items-center justify-between gap-2 text-lg">
					<TeamLogo code={g.away} src={game.team_logos?.away} />
					<span className="text-xs text-muted-foreground">@</span>
					<TeamLogo code={g.home} src={game.team_logos?.home} road />
				</div>
				<p className="text-sm text-muted-foreground">
					{easternTime(g.start_utc)} ET · {g.venue || "Venue unavailable"} ·{" "}
					<Badge variant="outline" className="rounded-md">
						{g.game_state}
					</Badge>
				</p>
				<FormStrip items={game.last10_form?.away} code={g.away} count={10} />
				<FormStrip items={game.last10_form?.home} code={g.home} count={10} />
				{game.data_status === "ready" ? null : (
					<Warn>Team data is stale or incomplete; player screening suppressed.</Warn>
				)}
				<Disclosure
					summary="Detailed L5/L10 5v5 metric tables and supporting assessment"
					className="mt-3 border-t pt-2"
				>
					<div className="grid gap-3 md:grid-cols-2">
						<TeamProfile team={game.away_team} code={g.away} label="Away" />
						<TeamProfile team={game.home_team} code={g.home} label="Home" />
					</div>
					{assessment.status === "descriptive_only" ? (
						<div className="mt-4">
							<h3 className="text-sm font-semibold">Overall matchup assessment</h3>
							<p className="mt-1 text-sm font-semibold">
								{assessment.lean
									? `Recent 5v5 advantage: ${assessment.lean}`
									: "No clear L10 5v5 advantage under the current comparison rules"}
							</p>
							<ul className="mt-1 list-disc pl-5 text-sm">
								{assessment.notes.map((note) => (
									<li key={note}>{note}</li>
								))}
							</ul>
							{assessment.limitations ? <Muted>{assessment.limitations}</Muted> : null}
						</div>
					) : (
						<Warn className="mt-4">Insufficient verified team data for an overall assessment.</Warn>
					)}
					<h3 className="mt-4 text-sm font-semibold">Specific attacking opportunities</h3>
					{signals.length ? (
						<ul className="mt-1 list-disc pl-5 text-sm">
							{signals.map((signal) => (
								<li key={signal}>{signal}</li>
							))}
						</ul>
					) : (
						<Muted>
							No unusually aligned offense-versus-defense pressure signals. This does not contradict the overall matchup
							assessment.
						</Muted>
					)}
				</Disclosure>
			</div>
		</ResearchSection>
	);
}
