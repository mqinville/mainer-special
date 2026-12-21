import { DatabaseZap, TriangleAlert } from "lucide-react";
import { useMemo } from "react";
import { DataDisclaimer } from "#/components/research/disclaimer";
import { ExternalLink, Meter, Muted } from "#/components/research/primitives";
import { Alert, AlertDescription, AlertTitle } from "#/components/ui/alert";
import { Card, CardContent, CardHeader, CardTitle } from "#/components/ui/card";
import { Input } from "#/components/ui/input";
import { Label } from "#/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "#/components/ui/select";
import type { ObservatoryData, ObservatorySnapshot } from "#/lib/documents";
import {
	MARKET_LABELS,
	MONEYPUCK_DATA_URL,
	OBSERVATORY_METRICS,
	PLAYER_LOGS_URL,
	percent,
	verifiedRate,
} from "#/lib/research";
import type { ObservatorySearch } from "#/lib/search";
import { cn } from "#/lib/utils";
import { consistencyRows, PlayerConsistencyTable } from "./player-table";

const DEFAULT_A = "EDM";
const DEFAULT_B = "PHI";

function TeamCard({ snapshot, code, window }: { snapshot: ObservatorySnapshot; code: string; window: "l5" | "l10" }) {
	const team = snapshot.teams[code];
	const w = team?.[window];
	return (
		<div className="min-w-0 rounded-lg border bg-background/40 p-3.5">
			<h3 className="text-sm font-semibold">{code}</h3>
			<Muted>
				Last 5v5 game: {team?.last_date || "unavailable"} ·{" "}
				{team ? `${team.available_games} source games` : "source games unavailable"}
			</Muted>
			{!w ? (
				<p className="mt-3 rounded-md border border-amber-800 bg-amber-950/40 px-3 py-2 text-sm text-amber-200">
					Incomplete {window.toUpperCase()} window. No tactical rates shown.
				</p>
			) : (
				<>
					<Muted>
						Coverage: {w.games} games · {w.first_date} to {w.last_date}
					</Muted>
					{OBSERVATORY_METRICS.map(([key, label, max, against]) => (
						<Meter
							key={key}
							label={label}
							ariaLabel={`${label} ${code}`}
							value={verifiedRate(w, key)}
							max={max}
							digits={2}
							tone={against ? "against" : "for"}
							missing="Unavailable"
						/>
					))}
					<Muted className="mt-2">
						xG share {percent(w.xg_share, 1)} · Corsi share {percent(w.corsi_share, 1)} · Fenwick share{" "}
						{percent(w.fenwick_share, 1)}
					</Muted>
				</>
			)}
		</div>
	);
}

function TeamSelect({
	id,
	label,
	value,
	codes,
	onChange,
}: {
	id: string;
	label: string;
	value: string;
	codes: string[];
	onChange: (code: string) => void;
}) {
	return (
		<div className="flex items-center gap-2">
			<Label htmlFor={id}>{label}</Label>
			<Select value={value} onValueChange={onChange}>
				<SelectTrigger id={id} size="sm">
					<SelectValue>{value}</SelectValue>
				</SelectTrigger>
				<SelectContent>
					{codes.map((code) => (
						<SelectItem key={code} value={code}>
							{code}
						</SelectItem>
					))}
				</SelectContent>
			</Select>
		</div>
	);
}

export interface ObservatoryViewProps {
	data: ObservatoryData;
	search: ObservatorySearch;
	onSearch: (patch: Partial<ObservatorySearch>, options?: { replace?: boolean }) => void;
}

/** Data Observatory: team 5v5 comparison, 32-team coverage and player historical consistency. */
export function ObservatoryView({ data, search, onSearch }: ObservatoryViewProps) {
	const { snapshot } = data;
	const rows = useMemo(
		() => (snapshot ? consistencyRows(snapshot.players, search.market, search.playerWindow, search.q) : []),
		[snapshot, search.market, search.playerWindow, search.q],
	);
	if (!snapshot) {
		return (
			<div className="grid gap-4">
				<h1 className="text-2xl font-bold">Data Observatory</h1>
				{data.snapshotError ? (
					<Alert role="status" className="border-amber-800 bg-amber-950/40 text-amber-200">
						<TriangleAlert aria-hidden="true" />
						<AlertTitle>Stored collector snapshot is unavailable</AlertTitle>
						<AlertDescription className="text-amber-200/90">{data.snapshotError}</AlertDescription>
					</Alert>
				) : (
					<Alert role="status">
						<DatabaseZap aria-hidden="true" />
						<AlertTitle>No publishable collector snapshot stored</AlertTitle>
						<AlertDescription>
							No snapshot has passed the publication gate yet. Nothing is shown in its place.
						</AlertDescription>
					</Alert>
				)}
				<DataDisclaimer />
			</div>
		);
	}

	const teamCodes = Object.keys(snapshot.teams).sort();
	const pick = (wanted: string | undefined, fallback: string, index: number) =>
		wanted && snapshot.teams[wanted] ? wanted : snapshot.teams[fallback] ? fallback : (teamCodes[index] ?? fallback);
	const teamA = pick(search.a, DEFAULT_A, 0);
	const teamB = pick(search.b, DEFAULT_B, 1);
	const sources = Object.values(snapshot.audit.team_5v5_sources);
	const ok = sources.filter((source) => source.status === "ok").length;
	const completeL10 = Object.values(snapshot.teams).filter((team) => team.l10 !== null).length;
	const stats: ReadonlyArray<readonly [string, string]> = [
		["Players", String(snapshot.players.length)],
		["Skater-game rows", snapshot.audit.skater_rows.toLocaleString("en-US")],
		["5v5 source teams", `${ok}/32`],
		["Complete L10 teams", `${completeL10}/32`],
	];
	const audit = data.audit;

	return (
		<div className="grid gap-4">
			<header>
				<h1 className="text-2xl font-bold">Data Observatory</h1>
				<p className="text-sm text-muted-foreground">
					Season {snapshot.season} · Snapshot through {snapshot.as_of} · Historical data only
				</p>
			</header>
			<div className="grid grid-cols-2 gap-3 md:grid-cols-4" id="stats">
				{stats.map(([label, value]) => (
					<div key={label} className="rounded-xl border bg-card p-4">
						<strong className="block text-2xl">{value}</strong>
						<span className="text-xs text-muted-foreground">{label}</span>
					</div>
				))}
			</div>

			<Card>
				<CardHeader>
					<CardTitle>
						<h2>Team 5v5 tactical comparison</h2>
					</CardTitle>
				</CardHeader>
				<CardContent>
					<div className="mb-4 flex flex-wrap gap-4">
						<TeamSelect id="teamA" label="Team A" value={teamA} codes={teamCodes} onChange={(a) => onSearch({ a })} />
						<TeamSelect id="teamB" label="Team B" value={teamB} codes={teamCodes} onChange={(b) => onSearch({ b })} />
						<div className="flex items-center gap-2">
							<Label htmlFor="window">Window</Label>
							<Select
								value={search.window}
								onValueChange={(value) => onSearch({ window: value === "l5" ? "l5" : "l10" })}
							>
								<SelectTrigger id="window" size="sm">
									<SelectValue>{search.window === "l5" ? "Last 5" : "Last 10"}</SelectValue>
								</SelectTrigger>
								<SelectContent>
									<SelectItem value="l5">Last 5</SelectItem>
									<SelectItem value="l10">Last 10</SelectItem>
								</SelectContent>
							</Select>
						</div>
					</div>
					<div className="grid gap-3 sm:grid-cols-2" id="comparison">
						<TeamCard snapshot={snapshot} code={teamA} window={search.window} />
						<TeamCard snapshot={snapshot} code={teamB} window={search.window} />
					</div>
					<Muted className="mt-3">
						Rates use summed 5-on-5 ice time. Both team charts use the same fixed absolute scales. A missing rate stays
						unavailable rather than becoming zero. This compares team trends; it does not calculate a betting edge.
					</Muted>
				</CardContent>
			</Card>

			<div className="grid gap-4 lg:grid-cols-2">
				<Card>
					<CardHeader>
						<CardTitle>
							<h2>All 32 teams · recent 5v5 coverage</h2>
						</CardTitle>
					</CardHeader>
					<CardContent>
						<Muted className="mb-3">
							Select a team to compare it. Team names without complete L10 data are marked.
						</Muted>
						<fieldset className="flex min-w-0 flex-wrap gap-1.5" id="teamButtons">
							<legend className="sr-only">Teams</legend>
							{teamCodes.map((code) => {
								const active = code === teamA || code === teamB;
								const incomplete = !snapshot.teams[code]?.l10;
								return (
									<button
										key={code}
										type="button"
										aria-pressed={active}
										onClick={() => onSearch({ b: code })}
										className={cn(
											"rounded-md border bg-background/40 px-2.5 py-1.5 text-sm outline-none hover:bg-muted focus-visible:ring-[3px] focus-visible:ring-ring/50",
											active && "border-sky-400 bg-sky-950/60",
										)}
									>
										{code}
										{incomplete ? (
											<>
												<span aria-hidden="true"> *</span>
												<span className="sr-only"> (incomplete L10)</span>
											</>
										) : null}
									</button>
								);
							})}
						</fieldset>
					</CardContent>
				</Card>

				<Card>
					<CardHeader>
						<CardTitle>
							<h2>Player historical consistency</h2>
						</CardTitle>
					</CardHeader>
					<CardContent>
						<div className="mb-3 flex flex-wrap items-center gap-3">
							<Input
								type="search"
								value={search.q}
								onChange={(event) => onSearch({ q: event.target.value }, { replace: true })}
								placeholder="Search player name or team"
								aria-label="Search player name or team"
								className="h-8 min-w-40 flex-1"
							/>
							<div className="flex items-center gap-2">
								<Label htmlFor="market">Market</Label>
								<Select
									value={search.market}
									onValueChange={(value) => onSearch({ market: value as ObservatorySearch["market"] })}
								>
									<SelectTrigger id="market" size="sm">
										<SelectValue>{MARKET_LABELS[search.market]}</SelectValue>
									</SelectTrigger>
									<SelectContent>
										{Object.entries(MARKET_LABELS).map(([key, label]) => (
											<SelectItem key={key} value={key}>
												{label}
											</SelectItem>
										))}
									</SelectContent>
								</Select>
							</div>
							<div className="flex items-center gap-2">
								<Label htmlFor="playerWindow">Window</Label>
								<Select
									value={search.playerWindow}
									onValueChange={(value) => onSearch({ playerWindow: value === "l5" ? "l5" : "l10" })}
								>
									<SelectTrigger id="playerWindow" size="sm">
										<SelectValue>{search.playerWindow.toUpperCase()}</SelectValue>
									</SelectTrigger>
									<SelectContent>
										<SelectItem value="l10">L10</SelectItem>
										<SelectItem value="l5">L5</SelectItem>
									</SelectContent>
								</Select>
							</div>
						</div>
						<PlayerConsistencyTable rows={rows} />
						<Muted className="mt-3">
							These percentages describe past games only, not future hit probabilities. The collector does not currently
							supply verified TOI, line deployment, injuries, or odds.
						</Muted>
					</CardContent>
				</Card>
			</div>

			<footer className="text-xs text-muted-foreground">
				<p>
					<strong className="text-foreground">Audit:</strong>{" "}
					<span id="audit">
						{snapshot.audit.warnings.length} source warnings; {ok} MoneyPuck team files loaded. Snapshot timestamp{" "}
						{snapshot.audit.generated_at_utc}.
					</span>{" "}
					Source <ExternalLink href={MONEYPUCK_DATA_URL}>MoneyPuck</ExternalLink> and{" "}
					<ExternalLink href={PLAYER_LOGS_URL}>NHL historical logs</ExternalLink>.
				</p>
				{audit ? (
					<p className="mt-1">
						Audit gate: {audit.passed ? "passed" : `failed (${audit.failure ?? "reason unavailable"})`}
						{audit.report
							? ` · ${audit.report["5v5_sources_ok"]}/32 MoneyPuck sources ok · complete team L5 ${audit.report.complete_team_l5}/32 · complete team L10 ${audit.report.complete_team_l10}/32${
									audit.report.missing_team_l10.length
										? ` · missing L10: ${audit.report.missing_team_l10.join(", ")}`
										: ""
								} · latest 5v5 game ${audit.report.latest_5v5_date}`
							: ""}
						{audit.reportError ? ` · ${audit.reportError}` : ""}
					</p>
				) : (
					<p className="mt-1">Audit report unavailable for this snapshot.</p>
				)}
				{snapshot.audit.warnings.length ? (
					<ul className="mt-1 list-disc pl-5">
						{snapshot.audit.warnings.map((warning) => (
							<li key={warning}>{warning}</li>
						))}
					</ul>
				) : null}
				<p className="mt-1">Server runtime: {data.runtime}</p>
				<DataDisclaimer />
			</footer>
		</div>
	);
}
