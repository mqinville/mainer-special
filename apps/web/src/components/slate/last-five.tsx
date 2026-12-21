import type { MatchupGame, RollingTeam } from "@mainer/core/schemas/derived";
import { ResearchSection, Unavailable } from "#/components/research/primitives";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "#/components/ui/table";
import { ALL_PRESSURE_METRICS, fixed, isNum, verifiedRate } from "#/lib/research";
import { cn } from "#/lib/utils";

/** L5 metrics only when the official window is complete; otherwise null (never zeros). */
function completeL5(team: RollingTeam | null | undefined) {
	const data = team?.l5;
	return data?.complete && data.metrics ? data.metrics : null;
}

function coverage(team: RollingTeam | null | undefined): string {
	const covered = team?.l5?.covered;
	return isNum(covered) ? `${covered}/5 verified` : "verified game count unavailable";
}

/** Official all-situations L5 per-game rates, side by side; the better shots and goals values are bold. */
export function LastFiveTable({ game }: { game: MatchupGame }) {
	const { away, home } = game.game;
	const pressure = game.all_situations_pressure;
	const a = completeL5(pressure?.away);
	const h = completeL5(pressure?.home);
	return (
		<ResearchSection
			id="last-five"
			size="md"
			className="border-t border-rule pt-8"
			title="Last 5 games, per game"
			description="Official NHL box scores, all situations."
		>
			<Table className="text-[15px]">
				<TableHeader>
					<TableRow className="border-rule hover:bg-transparent">
						<TableHead className="w-1/2 pl-0 text-xs font-semibold text-muted-foreground">Per game</TableHead>
						<TableHead className="text-right text-xs font-semibold text-muted-foreground">{away}</TableHead>
						<TableHead className="pr-0 text-right text-xs font-semibold text-muted-foreground">{home}</TableHead>
					</TableRow>
				</TableHeader>
				<TableBody>
					{ALL_PRESSURE_METRICS.map(([key, label, , conceded]) => {
						const av = verifiedRate(a, key);
						const hv = verifiedRate(h, key);
						const ranked = !key.startsWith("blocks") && av !== null && hv !== null && av.toFixed(1) !== hv.toFixed(1);
						const awayBetter = ranked && av > hv !== conceded;
						const homeBetter = ranked && !awayBetter;
						return (
							<TableRow key={key} className="border-rule hover:bg-transparent">
								<TableHead scope="row" className="h-auto py-3 pl-0 font-medium">
									{label}
								</TableHead>
								<TableCell className={cn("py-3 text-right tabular-nums", awayBetter && "font-bold")}>
									{av === null ? <Unavailable title={coverage(pressure?.away)} /> : fixed(av, 1)}
								</TableCell>
								<TableCell className={cn("py-3 pr-0 text-right tabular-nums", homeBetter && "font-bold")}>
									{hv === null ? <Unavailable title={coverage(pressure?.home)} /> : fixed(hv, 1)}
								</TableCell>
							</TableRow>
						);
					})}
				</TableBody>
			</Table>
			{!a || !h ? (
				<p className="mt-2 text-sm text-warning-foreground">
					{[!a ? `${away} (${coverage(pressure?.away)})` : null, !h ? `${home} (${coverage(pressure?.home)})` : null]
						.filter(Boolean)
						.join(" · ")}
					: L5 official all-situations boxscore coverage unavailable. No rolling values inferred.
				</p>
			) : null}
		</ResearchSection>
	);
}
