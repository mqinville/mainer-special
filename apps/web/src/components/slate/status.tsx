import type { MatchupFeed } from "@mainer/core/schemas/derived";
import { CircleAlert, Info, TriangleAlert } from "lucide-react";
import type { ReactNode } from "react";
import { Alert, AlertDescription, AlertTitle } from "#/components/ui/alert";
import type { SlateDocument } from "#/lib/documents";

export const HOBBY_BANNER =
	"HOBBY BRIEFING · Official NHL schedule and only source-backed statistics. Some player, 5v5 and PP/PK research may be incomplete. Missing figures are not zeros or predictions.";
export const REVIEW_ONLY_BANNER =
	"UNPUBLISHED SOURCE-COVERAGE REVIEW · Not a verified daily briefing. Matchups are official; player opportunities, form, 5v5 metrics, lineup units and coaching systems remain unavailable unless independently sourced. Never publish or use for bet decisions.";

function StatusAlert({
	tone,
	title,
	children,
	id,
}: {
	tone: "info" | "warn";
	title?: ReactNode;
	children: ReactNode;
	id?: string;
}) {
	const Icon = tone === "warn" ? TriangleAlert : Info;
	return (
		<Alert
			id={id}
			role="status"
			aria-live="polite"
			className={tone === "warn" ? "border-amber-800 bg-amber-950/40 text-amber-200" : "bg-card"}
		>
			<Icon aria-hidden="true" />
			{title ? <AlertTitle>{title}</AlertTitle> : null}
			<AlertDescription className={tone === "warn" ? "text-amber-200/90" : undefined}>{children}</AlertDescription>
		</Alert>
	);
}

/** Header line: slate date, history cutoff and collection timestamp. */
export function SlateMeta({ feed }: { feed: MatchupFeed }) {
	return (
		<p className="text-sm text-muted-foreground">
			Eastern slate {feed.slate_date_eastern} • Source through{" "}
			{feed.historical_games_through || feed.data_snapshot_as_of} • Data collection {feed.generated_at_utc}
		</p>
	);
}

/** Partial-source failures recorded in the document, rendered instead of hidden. */
function partialWarnings(feed: MatchupFeed): string[] {
	const warnings: string[] = [];
	if (feed.source_status) warnings.push(`Source status: ${feed.source_status.replaceAll("_", " ")}.`);
	const assets = feed.team_asset_audit;
	if ("form_missing" in assets) {
		for (const [team, reason] of Object.entries(assets.form_missing)) {
			warnings.push(`${team} official team form unavailable: ${reason}`);
		}
		for (const [team, reason] of Object.entries(assets.logos_missing)) {
			warnings.push(`${team} official logo unavailable: ${reason}`);
		}
	}
	const deployment = feed.deployment_audit;
	if (deployment && "status" in deployment) {
		warnings.push(`Official player ice-time research unavailable${deployment.error ? `: ${deployment.error}` : "."}`);
	} else if (deployment) {
		const failed = Object.keys(deployment.boxscore_failures).length;
		if (failed) warnings.push(`${failed} official boxscore downloads failed for player ice-time research.`);
		const situational = deployment.situational;
		if (situational && "status" in situational) {
			warnings.push(`MoneyPuck situational ice time unavailable${situational.error ? `: ${situational.error}` : "."}`);
		} else if (situational) {
			for (const [team, reason] of Object.entries(situational.teams_missing)) {
				warnings.push(`${team} situational ice time unavailable: ${reason}`);
			}
		}
	}
	const pressure = feed.all_situations_pressure_audit;
	if (pressure && "status" in pressure) {
		warnings.push(`Official all-situations pressure unavailable${pressure.error ? `: ${pressure.error}` : "."}`);
	} else if (pressure) {
		for (const [key, reason] of Object.entries(pressure.issues)) {
			warnings.push(`All-situations pressure ${key}: ${reason}`);
		}
	}
	const notReady = feed.games.filter((game) => game.data_status !== "ready").length;
	if (notReady) {
		warnings.push(
			`${notReady} of ${feed.games.length} matchups have stale or incomplete team data; player screening is suppressed there.`,
		);
	}
	return warnings;
}

/**
 * Section 1: snapshot and feed status, stale-day, review-only / hobby and
 * partial-coverage banners.
 */
export function SlateStatus({ document, day, today }: { document: SlateDocument; day: string; today: string }) {
	const { feed, hobby } = document;
	const sourceThrough = feed.historical_games_through || feed.data_snapshot_as_of;
	const screened = new Set(
		feed.games.flatMap((game) =>
			Object.values(game.player_opportunities ?? {})
				.flat()
				.map((player) => `${player.team}:${player.source_player_id}`),
		),
	).size;
	const documentDay = feed.slate_date_eastern;
	const envelopeMismatch = hobby !== null && hobby.slate_date_eastern !== documentDay;
	const warnings = partialWarnings(feed);
	const banner = feed.review_only === true ? REVIEW_ONLY_BANNER : feed.hobby_release === true ? HOBBY_BANNER : null;
	return (
		<div className="grid gap-2">
			<StatusAlert tone="info" id="feed-status">
				{document.kind === "hobby" ? "Hobby research" : "Pregame research"} loaded for {documentDay} ET · Generated{" "}
				{hobby?.generated_at_utc ?? feed.generated_at_utc}.
			</StatusAlert>
			{documentDay !== day || envelopeMismatch ? (
				<StatusAlert tone="warn" title="Date-mismatched research">
					The stored document covers {documentDay}
					{envelopeMismatch ? ` (envelope ${hobby?.slate_date_eastern})` : ""}, not the requested Eastern date {day}. Do
					not treat it as research for {day}.
				</StatusAlert>
			) : null}
			{day !== today ? (
				<StatusAlert tone="warn" title="Not today's slate">
					This is the stored research for {day} ET; today's Eastern slate is {today}. It is historical; do not treat it
					as today's analysis.
				</StatusAlert>
			) : null}
			{banner ? (
				<StatusAlert tone="warn" id="review-only-warning">
					{banner}
				</StatusAlert>
			) : null}
			<div id="intro" className="rounded-lg border bg-card px-4 py-2.5 text-sm">
				<strong>Snapshot overview</strong>
				<span className="ml-3 text-xs text-muted-foreground">
					{feed.games_upcoming} games · {screened} screened players · Source through {sourceThrough}
				</span>
			</div>
			{hobby ? (
				<StatusAlert tone="info" title={`Research coverage · ${hobby.slate_date_eastern}`}>
					{hobby.quality.research_matchups_used}/{hobby.quality.research_matchups_total} official matchups with
					screening research ({hobby.quality.ready_research_matchups} with complete team data) · official team form for{" "}
					{hobby.quality.team_form_covered} teams · observed lineups for {hobby.quality.lineup_teams} teams · verified
					coaching for {hobby.quality.coaching_teams} teams. Missing optional evidence is not zero and remains
					unverified.
				</StatusAlert>
			) : null}
			{warnings.length ? (
				<Alert role="status" className="border-amber-800 bg-amber-950/40 text-amber-200">
					<CircleAlert aria-hidden="true" />
					<AlertTitle>Partial or unavailable sources</AlertTitle>
					<AlertDescription className="text-amber-200/90">
						<ul className="list-disc pl-4">
							{warnings.map((warning) => (
								<li key={warning}>{warning}</li>
							))}
						</ul>
					</AlertDescription>
				</Alert>
			) : null}
		</div>
	);
}
