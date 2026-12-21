import { DataDisclaimer } from "#/components/research/disclaimer";
import { ExternalLink } from "#/components/research/primitives";
import type { SlateDocument } from "#/lib/documents";

/** Section 11: where this page's research came from, plus the data-source disclaimer. */
export function SlateProvenance({
	document,
	runtime,
	disclaimer = true,
}: {
	document: SlateDocument;
	runtime: string;
	/** False where the page already shows the data disclaimer (matchup footer). */
	disclaimer?: boolean;
}) {
	const { feed, hobby } = document;
	const schedule = feed.schedule_source || feed.source_url;
	return (
		<footer
			id="build-provenance"
			className="flex flex-col gap-2 border-t pt-6 text-[13px] leading-normal text-muted-foreground"
		>
			<h2 className="text-sm font-semibold text-foreground">Provenance</h2>
			<ul className="grid gap-0.5 text-xs">
				<li>
					{document.kind === "hobby" ? "Hobby briefing" : "Pregame matchup research"} document #{document.documentId} ·
					schema {feed.schema_version}
					{hobby ? " in mainer-hobby-briefing-v1 envelope" : ""} · generated{" "}
					{hobby?.generated_at_utc ?? feed.generated_at_utc} · current for this Eastern date since {document.updatedAt}
				</li>
				{feed.research_generated_at_utc ? <li>Research generated {feed.research_generated_at_utc}</li> : null}
				{feed.source_snapshot_collected_at_utc ? (
					<li>Source snapshot collected {feed.source_snapshot_collected_at_utc}</li>
				) : null}
				<li>
					Data snapshot as of {feed.data_snapshot_as_of}
					{feed.historical_games_through ? ` · historical games through ${feed.historical_games_through}` : ""}
				</li>
				{schedule ? (
					<li>
						Official schedule: <ExternalLink href={schedule}>{schedule}</ExternalLink>
					</li>
				) : null}
				{feed.screening_definition ? <li>Screening definition: {feed.screening_definition}</li> : null}
				{feed.slate_shortlist_method ? <li>Shortlist method: {feed.slate_shortlist_method}</li> : null}
				<li>Server runtime: {runtime}</li>
			</ul>
			<p className="text-xs">
				Data: NHL official schedule + MoneyPuck 5v5 team records + historical skater logs. No goalie, injury, line
				combinations, PP roles, current odds or predictive betting probabilities are verified in this screen.
			</p>
			{disclaimer ? <DataDisclaimer /> : null}
		</footer>
	);
}
