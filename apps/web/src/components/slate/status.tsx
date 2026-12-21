import type { MatchupFeed } from "@mainer/core/schemas/derived";
import { CircleAlert, Info, TriangleAlert } from "lucide-react";
import type { ReactNode } from "react";
import { Alert, AlertDescription, AlertTitle } from "#/components/ui/alert";
import type { SlateDocument } from "#/lib/documents";
import { dayLabel, easternClock } from "#/lib/research";
import { cn } from "#/lib/utils";

export const HOBBY_BANNER =
	"HOBBY BRIEFING · Official NHL schedule and only source-backed statistics. Some player, 5v5 and PP/PK research may be incomplete. Missing figures are not zeros or predictions.";
export const REVIEW_ONLY_BANNER =
	"UNPUBLISHED SOURCE-COVERAGE REVIEW · Not a verified daily briefing. Matchups are official; player opportunities, form, 5v5 metrics, lineup units and coaching systems remain unavailable unless independently sourced. Never publish or use for bet decisions.";

const WARN_ALERT = "border-0 bg-caution text-caution-foreground";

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
		<Alert id={id} role="status" aria-live="polite" className={tone === "warn" ? WARN_ALERT : "border-0 bg-card"}>
			<Icon aria-hidden="true" />
			{title ? <AlertTitle className="font-semibold">{title}</AlertTitle> : null}
			<AlertDescription className={tone === "warn" ? "text-caution-foreground/90" : undefined}>
				{children}
			</AlertDescription>
		</Alert>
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

function documentDayMismatch(document: SlateDocument, day: string): { mismatch: boolean; envelope: boolean } {
	const envelope = document.hobby !== null && document.hobby.slate_date_eastern !== document.feed.slate_date_eastern;
	return { mismatch: document.feed.slate_date_eastern !== day || envelope, envelope };
}

/**
 * Banners that stay on screen above the slate and every matchup tab: research
 * for another date and the unpublished review-only warning.
 */
export function CriticalNotices({ document, day }: { document: SlateDocument; day: string }) {
	const { feed, hobby } = document;
	const { mismatch, envelope } = documentDayMismatch(document, day);
	const reviewOnly = feed.review_only === true;
	if (!mismatch && !reviewOnly) return null;
	return (
		<div className="grid gap-2">
			{mismatch ? (
				<StatusAlert tone="warn" title="Date-mismatched research">
					The stored document covers {feed.slate_date_eastern}
					{envelope ? ` (envelope ${hobby?.slate_date_eastern})` : ""}, not the requested Eastern date {day}. Do not
					treat it as research for {day}.
				</StatusAlert>
			) : null}
			{reviewOnly ? (
				<StatusAlert tone="warn" id="review-only-warning">
					{REVIEW_ONLY_BANNER}
				</StatusAlert>
			) : null}
		</div>
	);
}

/** Whether the status pill should flag the document (past slate, partial sources, banners). */
export function needsAttention(document: SlateDocument, day: string, today: string): boolean {
	return (
		day !== today ||
		partialWarnings(document.feed).length > 0 ||
		document.feed.review_only === true ||
		documentDayMismatch(document, day).mismatch
	);
}

/**
 * Feed status, stale-day and hobby banners, research coverage and partial-source
 * warnings: the details behind the status pill (and the matchup Sources tab).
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
	const warnings = partialWarnings(feed);
	return (
		<div className="grid gap-2">
			<StatusAlert tone="info" id="feed-status">
				{document.kind === "hobby" ? "Hobby research" : "Pregame research"} loaded for {feed.slate_date_eastern} ET ·
				Generated {hobby?.generated_at_utc ?? feed.generated_at_utc}.
			</StatusAlert>
			{day !== today ? (
				<StatusAlert tone="warn" title="Not today's slate">
					This is the stored research for {day} ET; today's Eastern slate is {today}. It is historical; do not treat it
					as today's analysis.
				</StatusAlert>
			) : null}
			{feed.review_only !== true && feed.hobby_release === true ? (
				<StatusAlert tone="warn">{HOBBY_BANNER}</StatusAlert>
			) : null}
			<div id="intro" className="bg-card px-4 py-2.5 text-sm">
				<strong className="font-semibold">Snapshot overview</strong>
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
				<Alert role="status" className={WARN_ALERT}>
					<CircleAlert aria-hidden="true" />
					<AlertTitle className="font-semibold">Partial or unavailable sources</AlertTitle>
					<AlertDescription className="text-caution-foreground/90">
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

/**
 * One-line status with the full details on click (a native disclosure, so the
 * details stay in the server-rendered page).
 */
export function StatusPill({ document, day, today }: { document: SlateDocument; day: string; today: string }) {
	const { feed, hobby } = document;
	const generated = hobby?.generated_at_utc ?? feed.generated_at_utc;
	const through = feed.historical_games_through || feed.data_snapshot_as_of;
	const attention = needsAttention(document, day, today);
	const partial = partialWarnings(feed).length > 0;
	return (
		<details className="group w-full open:basis-full sm:w-auto">
			<summary className="ml-auto flex min-h-11 w-fit cursor-pointer list-none items-center gap-2 text-[13px] font-medium text-muted-foreground outline-none hover:text-foreground focus-visible:ring-[3px] focus-visible:ring-ring/50 [&::-webkit-details-marker]:hidden">
				<span
					aria-hidden="true"
					className={cn("size-2 rounded-full", attention ? "bg-caution-foreground" : "bg-positive-foreground")}
				/>
				<span>
					Updated {easternClock(generated)} · stats through {dayLabel(through, { month: "short", day: "numeric" })}
					{partial ? " · some sources partial" : day !== today ? " · past slate" : ""}
				</span>
				<Info aria-hidden="true" className="size-4 shrink-0" />
				<span className="sr-only">Show research status details</span>
			</summary>
			<div className="mt-3">
				<SlateStatus document={document} day={day} today={today} />
			</div>
		</details>
	);
}
