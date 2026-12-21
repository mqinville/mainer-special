import { ExternalLink } from "#/components/research/primitives";
import { MONEYPUCK_DATA_URL, PLAYER_LOGS_URL } from "#/lib/research";

/** MoneyPuck credit, non-commercial notice and the research-only caveat; shown on every page. */
export function DataDisclaimer({ children }: { children?: React.ReactNode }) {
	return (
		<div className="mt-2 grid gap-1.5 text-[13px] leading-normal text-muted-foreground" id="data-disclaimer">
			{children}
			<p>
				<strong className="font-semibold text-foreground">Attribution:</strong> 5v5 team and situational data from{" "}
				<ExternalLink href={MONEYPUCK_DATA_URL}>MoneyPuck.com</ExternalLink>, used under its stated noncommercial data
				terms; historical skater logs from <ExternalLink href={PLAYER_LOGS_URL}>NHL historical logs</ExternalLink>
				{"; "}
				schedule, rosters and boxscores from the official NHL API. This site is intended for personal research, not
				commercial redistribution.
			</p>
			<p>
				Historical research only: not a probability and not a betting recommendation. Missing or unverified values are
				shown as unavailable, never as zero.
			</p>
		</div>
	);
}
