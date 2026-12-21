import type { MatchupGame, TeamWindow } from "@mainer/core/schemas/derived";
import { Muted, ResearchSection, Warn } from "#/components/research/primitives";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "#/components/ui/table";
import { fixed, PROFILE_ROWS } from "#/lib/research";

type TeamPair = MatchupGame["away_team"];

function TeamProfile({ team, code, label }: { team: TeamPair | undefined; code: string; label: string }) {
	const l10: TeamWindow | null | undefined = team?.l10;
	const l5: TeamWindow | null | undefined = team?.l5;
	return (
		<div className="flex min-w-0 flex-col gap-2 border bg-card p-5">
			<h3 className="text-lg font-bold tracking-tight">
				{code} · {label}
			</h3>
			{!l10 ? (
				<Warn>Incomplete L10 team profile</Warn>
			) : (
				<>
					<Muted>
						L10 {l10.first_date} to {l10.last_date}
					</Muted>
					<Table>
						<TableHeader>
							<TableRow className="border-rule hover:bg-transparent">
								<TableHead className="pl-0 text-xs font-semibold text-muted-foreground">5v5 stat</TableHead>
								<TableHead className="text-right text-xs font-semibold text-muted-foreground">L5</TableHead>
								<TableHead className="pr-0 text-right text-xs font-semibold text-muted-foreground">L10</TableHead>
							</TableRow>
						</TableHeader>
						<TableBody>
							{PROFILE_ROWS.map(([name, key]) => (
								<TableRow key={key} className="border-rule">
									<TableCell className="pl-0">{name}</TableCell>
									<TableCell className="text-right tabular-nums">{fixed(l5?.[key], 2)}</TableCell>
									<TableCell className="pr-0 text-right font-semibold tabular-nums">{fixed(l10[key], 2)}</TableCell>
								</TableRow>
							))}
						</TableBody>
					</Table>
				</>
			)}
		</div>
	);
}

/** Detailed L5/L10 5v5 metric tables for both teams. */
export function TeamProfileSection({ game }: { game: MatchupGame }) {
	return (
		<ResearchSection
			id="section-team-profile"
			title="5-on-5 team profile"
			size="md"
			description="MoneyPuck, per 60 minutes."
		>
			<div className="grid gap-4 md:grid-cols-2">
				<TeamProfile team={game.away_team} code={game.game.away} label="Away" />
				<TeamProfile team={game.home_team} code={game.game.home} label="Home" />
			</div>
		</ResearchSection>
	);
}
