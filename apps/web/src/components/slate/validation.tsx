import type { BacktestReport, SettlementStatus } from "@mainer/core/schemas/derived";
import { Disclosure, Muted, ResearchSection, StatTile, Warn } from "#/components/research/primitives";
import { Badge } from "#/components/ui/badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "#/components/ui/table";
import { isNum, marketLabel, percent } from "#/lib/research";
import { cn } from "#/lib/utils";

const STATUS_STYLES: Record<SettlementStatus, string> = {
	hit: "text-positive-foreground",
	miss: "text-negative-foreground",
	pending: "text-muted-foreground",
	unverified: "text-muted-foreground",
};

/** Counts render as an em dash when absent; a missing count is never zero. */
function count(value: unknown): string {
	return isNum(value) ? String(value) : "—";
}

/** Section 10: frozen pregame shortlists compared with verified final games. */
export function ValidationSection({ report, error }: { report: BacktestReport | null; error: string | null }) {
	return (
		<ResearchSection
			id="section-validation"
			title="Track record"
			description="Prospective screening audit: frozen pregame shortlists checked against verified final games."
			aside={
				<Badge variant="secondary" className="px-2.5 py-1">
					Historical outcomes only
				</Badge>
			}
		>
			<div id="validation">
				{error ? <Warn>{error}</Warn> : null}
				{!report ? (
					error ? null : (
						<p className="text-sm text-muted-foreground">
							No prospective screening audit is stored through this Eastern date. Nothing is shown in its place.
						</p>
					)
				) : (
					<ValidationBody report={report} />
				)}
			</div>
		</ResearchSection>
	);
}

function ValidationBody({ report }: { report: BacktestReport }) {
	const summary = report.summary;
	const hitFrequency = summary.resolved > 0 ? percent(summary.observed_hit_rate, 1) : "—";
	const grid: ReadonlyArray<readonly [string, string]> = [
		["Frozen days", count(report.archive_days)],
		["Verified outcomes", count(summary.resolved)],
		["Observed hits", count(summary.hits)],
		["Hit frequency", hitFrequency],
	];
	const entries = report.entries.slice(-30).reverse();
	return (
		<>
			<Muted>
				Frozen pregame selections are compared with independently verified final-game records. No odds, calibrated
				probabilities or profitability claims. Audit through {report.through_date}.
			</Muted>
			<div className="my-3 grid grid-cols-2 gap-2.5 md:grid-cols-4">
				{grid.map(([label, value]) => (
					<StatTile key={label} label={label} className="bg-card">
						{value}
					</StatTile>
				))}
			</div>
			<Disclosure summary="Method and market breakdown">
				<Muted>{report.evaluation}</Muted>
				<div className="my-2 flex flex-wrap gap-3 text-xs">
					{Object.entries(report.by_market ?? {}).map(([key, market]) => (
						<span key={key}>
							{marketLabel(key)}: {count(market.hits)}/{count(market.resolved)}
							{market.resolved > 0 && isNum(market.observed_hit_rate)
								? ` (${percent(market.observed_hit_rate, 0)})`
								: " (not yet measured)"}
						</span>
					))}
				</div>
				<Muted>
					Awaiting verification: {count(summary.pending)} · Unverified player appearances: {count(summary.unverified)}.
					Excluded from hit-frequency denominator. Small samples are not statistically reliable; results can change as
					more pregame slates accumulate.
				</Muted>
				{entries.length ? (
					<div className="mt-2 max-h-72 overflow-y-auto">
						<Table className="min-w-[590px] text-xs">
							<TableHeader>
								<TableRow>
									<TableHead>ET date</TableHead>
									<TableHead>Player</TableHead>
									<TableHead>Matchup</TableHead>
									<TableHead>Market</TableHead>
									<TableHead>Outcome</TableHead>
									<TableHead>Actual</TableHead>
								</TableRow>
							</TableHeader>
							<TableBody>
								{entries.map((entry) => (
									<TableRow
										key={`${entry.slate_date_eastern}:${entry.source_player_id}:${entry.market}:${entry.game_id}`}
									>
										<TableCell>{entry.slate_date_eastern}</TableCell>
										<TableCell>{entry.player}</TableCell>
										<TableCell>
											{entry.away} @ {entry.home}
										</TableCell>
										<TableCell>{marketLabel(entry.market)}</TableCell>
										<TableCell className={cn(STATUS_STYLES[entry.status])}>{entry.status}</TableCell>
										<TableCell className="tabular-nums">{isNum(entry.actual) ? entry.actual : "—"}</TableCell>
									</TableRow>
								))}
							</TableBody>
						</Table>
					</div>
				) : null}
			</Disclosure>
		</>
	);
}
