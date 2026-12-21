import type { LineupTeam, MatchupFeed, MatchupGame } from "@mainer/core/schemas/derived";
import { Fragment, type ReactNode } from "react";
import { ExternalLink, Muted, ResearchSection } from "#/components/research/primitives";
import { Badge } from "#/components/ui/badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "#/components/ui/table";
import { SPECIAL_TEAM_KEYS, type SpecialTeamKey, unitEvidence } from "#/lib/lineups";
import { CoachIntelligence } from "./coaching";

function NotVerified({ children = "Not verified" }: { children?: ReactNode }) {
	return <span className="text-warning-foreground">{children}</span>;
}

function Names({ names }: { names: string[] | null | undefined }) {
	return Array.isArray(names) && names.length ? names.join(" · ") : <NotVerified />;
}

function HeadingRow({ children }: { children: ReactNode }) {
	return (
		<TableRow className="border-rule bg-muted hover:bg-muted">
			<TableCell
				colSpan={3}
				className="text-center text-xs font-bold tracking-[0.06em] text-muted-foreground uppercase"
			>
				{children}
			</TableCell>
		</TableRow>
	);
}

function UnitLabel({ children }: { children: ReactNode }) {
	return (
		<span className="inline-block min-w-10 bg-secondary px-1.5 py-0.5 text-xs font-bold text-foreground">
			{children}
		</span>
	);
}

function UnitRows({
	title,
	count,
	prefix,
	pick,
	away,
	home,
}: {
	title: string;
	count: number;
	prefix: string;
	pick: (team: LineupTeam | null, index: number) => string[] | null | undefined;
	away: LineupTeam | null;
	home: LineupTeam | null;
}) {
	return (
		<>
			<HeadingRow>{title}</HeadingRow>
			{Array.from({ length: count }, (_, index) => `${prefix}${index + 1}`).map((label, index) => (
				<TableRow key={label} className="border-rule">
					<TableCell className="w-[45%] text-center whitespace-normal">
						<Names names={pick(away, index)} />
					</TableCell>
					<TableCell className="w-[10%] text-center">
						<UnitLabel>{label}</UnitLabel>
					</TableCell>
					<TableCell className="w-[45%] text-center whitespace-normal">
						<Names names={pick(home, index)} />
					</TableCell>
				</TableRow>
			))}
		</>
	);
}

function SpecialTeamCell({ team, unit, index }: { team: LineupTeam | null; unit: SpecialTeamKey; index: number }) {
	const assigned = team?.special_teams?.[index];
	if (!Array.isArray(assigned) || assigned.length !== (unit.startsWith("PP") ? 5 : 4)) {
		return <NotVerified>Unit not verified</NotVerified>;
	}
	const evidence = unitEvidence(team, unit);
	if (!evidence?.source_url) return <NotVerified>Source missing</NotVerified>;
	const projected = evidence.scope === "projected";
	return (
		<div>
			<div className="mx-auto max-w-sm text-sm leading-relaxed">{assigned.join(" · ")}</div>
			<div className="mt-1 text-[11px] text-muted-foreground">
				<span className={projected ? "text-caution-foreground" : "text-positive-foreground"}>
					{projected ? "Projected" : "Observed prior game"}
				</span>{" "}
				· {projected ? "Dated projection" : `Observed ${evidence.observed_date || "previous game"}`} ·{" "}
				<ExternalLink href={evidence.source_url}>Source</ExternalLink>
			</div>
		</div>
	);
}

/**
 * Section 5 (hobby briefings): observed previous-game lines, PP/PK units and
 * coaching for the selected matchup. Dated, partial by design; nothing inferred.
 */
export function LineupsSection({ feed, game }: { feed: MatchupFeed; game: MatchupGame }) {
	const data = feed.lineup_profiles;
	const { away, home } = game.game;
	const safeDate = data?.as_of === feed.slate_date_eastern;
	const A = safeDate ? (data?.teams?.[away] ?? null) : null;
	const H = safeDate ? (data?.teams?.[home] ?? null) : null;
	const previousObserved = data?.status === "observed_previous_game";
	const gameSource = A?.lineup_evidence?.source_url || H?.lineup_evidence?.source_url;
	const hasLines = safeDate && Boolean(A || H);
	const slateTeams = [...new Set(feed.games.flatMap((entry) => [entry.game.away, entry.game.home]))];
	const missingTeams = slateTeams.filter((code) => !safeDate || !data?.teams?.[code]);
	return (
		<ResearchSection id="lineups" size="md" title={`Lineups · ${away} vs ${home}`}>
			<div className="my-2 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
				<Badge variant="secondary">
					{safeDate
						? previousObserved
							? "Observed previous game · not confirmed tonight"
							: "Projected · not confirmed"
						: "Not verified"}
				</Badge>
				<span>
					{previousObserved
						? "Previous-game 5v5 and PP/PK observations; roster-listed goalies only."
						: "Even-strength lineup projections and latest observed special teams are sourced independently."}
				</span>
				<span>
					{safeDate && gameSource ? (
						<ExternalLink href={gameSource}>
							{data?.source?.publisher || "Source"} · {data?.published_date}
						</ExternalLink>
					) : (
						"Source coverage unavailable"
					)}
				</span>
			</div>
			<Table className="table-fixed text-xs">
				<TableHeader>
					<TableRow>
						<TableHead className="text-center">{away}</TableHead>
						<TableHead className="w-[10%] text-center">Unit</TableHead>
						<TableHead className="text-center">{home}</TableHead>
					</TableRow>
				</TableHeader>
				<TableBody>
					{hasLines ? (
						<>
							<UnitRows
								title="Forwards"
								count={4}
								prefix="L"
								pick={(team, i) => team?.forwards?.[i]}
								away={A}
								home={H}
							/>
							<UnitRows title="Defense" count={3} prefix="D" pick={(team, i) => team?.defense?.[i]} away={A} home={H} />
							<UnitRows
								title="Goaltenders"
								count={2}
								prefix="G"
								pick={(team, i) => (team?.goalies?.[i] ? [team.goalies[i]] : null)}
								away={A}
								home={H}
							/>
							<HeadingRow>Special teams · power play</HeadingRow>
							{SPECIAL_TEAM_KEYS.map((unit, index) => (
								<Fragment key={unit}>
									{index === 2 ? <HeadingRow>Special teams · penalty kill</HeadingRow> : null}
									<TableRow className="border-rule">
										<TableCell className="text-center whitespace-normal">
											<SpecialTeamCell team={A} unit={unit} index={index} />
										</TableCell>
										<TableCell className="text-center">
											<UnitLabel>{unit}</UnitLabel>
										</TableCell>
										<TableCell className="text-center whitespace-normal">
											<SpecialTeamCell team={H} unit={unit} index={index} />
										</TableCell>
									</TableRow>
								</Fragment>
							))}
						</>
					) : (
						<TableRow>
							<TableCell colSpan={3} className="whitespace-normal text-warning-foreground">
								No dated, source-verified projected lines were collected for this matchup. Nothing inferred from player
								history.
							</TableCell>
						</TableRow>
					)}
				</TableBody>
			</Table>
			{hasLines ? (
				<Muted className="mt-2">
					Special-teams units show{" "}
					<strong>observed five-player/four-player combinations from each team’s most recent completed game</strong>,
					not tonight’s confirmed units. Where observed evidence was missing, a separately sourced projection is
					labelled as such. PP membership may change; PK exposure supports role context but does not predict blocked
					shots.
				</Muted>
			) : (
				<p className="mt-2 text-sm text-warning-foreground">
					Special-teams assignments unavailable without dated evidence.
				</p>
			)}
			<Muted className="mt-2">
				{previousObserved
					? "Goalies are drawn from the current NHL team roster only, NOT from a starting-goalie prediction."
					: "Goalies appear in NHL.com listing order, not confirmed starting order."}{" "}
				Review scratches and updated lineup reports before game time.
			</Muted>
			<Muted className="mt-2">
				{missingTeams.length
					? `No dated lineup observation for: ${missingTeams.join(", ")}. Missing lineups are unverified, not empty.`
					: "Dated lineup observations collected for every team on this slate."}
			</Muted>
			<CoachIntelligence feed={feed} game={game} />
		</ResearchSection>
	);
}
