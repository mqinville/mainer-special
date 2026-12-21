import type { Market } from "@mainer/core/schemas/derived";
import { ArrowRight, CalendarX2 } from "lucide-react";
import { DataDisclaimer } from "#/components/research/disclaimer";
import { Alert, AlertDescription, AlertTitle } from "#/components/ui/alert";
import type { SlatePageData } from "#/lib/documents";
import { dayLabel, easternClock } from "#/lib/research";
import type { SlateSearch } from "#/lib/search";
import { DateStrip } from "./date-strip";
import { AnchorDayLink, type DayLinkComponent } from "./day-link";
import { MatchupView } from "./matchup-view";
import { leadCounts, SlateOverview } from "./overview";
import { SlateProvenance } from "./provenance";
import { ShortlistSection } from "./shortlist";
import { CriticalNotices, StatusPill } from "./status";
import { ValidationSection } from "./validation";

export type { DayLinkComponent } from "./day-link";

export const NO_RESEARCH_MESSAGE = "No research stored for this Eastern date";

/** Eyebrow date, "Today's slate" (or the past date) and a one-line summary. */
function SlateHeading({ day, today, summary }: { day: string; today: string; summary?: string }) {
	return (
		<div className="flex flex-col gap-2">
			<p className="text-sm font-medium text-muted-foreground">
				{dayLabel(day, { weekday: "long", month: "long", day: "numeric" })} · Eastern time
			</p>
			<h1 className="text-[44px] leading-[1.05] font-extrabold tracking-[-0.025em]">
				{day === today ? "Today's " : `${dayLabel(day, { weekday: "long" })}'s `}
				<em className="text-brand italic">slate</em>
			</h1>
			{summary ? <p className="text-base text-soft-foreground">{summary}</p> : null}
		</div>
	);
}

/** Recent stored days as plain links (the no-research state). */
function RecentDays({ days, DayLink }: { days: string[]; DayLink: DayLinkComponent }) {
	if (!days.length)
		return <p className="text-sm text-muted-foreground">No research is stored for any Eastern date yet.</p>;
	return (
		<nav aria-label="Eastern dates with stored research" className="flex flex-col gap-3">
			<h2 className="text-sm font-semibold text-soft-foreground">Recent days with research</h2>
			<ul className="flex flex-wrap gap-2.5">
				{days.map((day) => (
					<li key={day}>
						<DayLink
							day={day}
							className="flex min-w-30 flex-col gap-0.5 py-2.5 pr-4 text-foreground no-underline hover:text-brand"
						>
							<span className="text-xs text-muted-foreground">{dayLabel(day, { weekday: "long" })}</span>
							<span className="font-semibold tabular-nums">{dayLabel(day, { month: "short", day: "numeric" })}</span>
							<span className="sr-only">{day}</span>
						</DayLink>
					</li>
				))}
			</ul>
		</nav>
	);
}

export interface SlateViewProps {
	data: SlatePageData;
	search: SlateSearch;
	/** Merge a search-param patch into the URL. */
	onSearch: (
		patch: Partial<SlateSearch>,
		options?: { replace?: boolean; hash?: string; resetScroll?: boolean },
	) => void;
	onDay: (day: string) => void;
	DayLink?: DayLinkComponent;
}

/**
 * The slate page: the landing (date strip, game cards, player leads, track
 * record) or, with `?game=`, that game's tabbed matchup view.
 */
export function SlateView({ data, search, onSearch, onDay, DayLink = AnchorDayLink }: SlateViewProps) {
	const { document, day } = data;
	const dateStrip = (
		<DateStrip day={day} today={data.today} availableDays={data.availableDays} onDay={onDay} DayLink={DayLink} />
	);

	if (!document) {
		const latest = data.availableDays.find((option) => option !== day);
		return (
			<div className="flex flex-col gap-7 pt-4">
				<SlateHeading day={day} today={data.today} />
				{dateStrip}
				{data.documentError ? (
					<Alert role="status" className="border-0 bg-caution text-caution-foreground">
						<CalendarX2 aria-hidden="true" />
						<AlertTitle className="font-semibold">Stored research for {day} is unavailable</AlertTitle>
						<AlertDescription className="text-caution-foreground/90">{data.documentError}</AlertDescription>
					</Alert>
				) : (
					<section
						aria-labelledby="no-research-title"
						data-no-research=""
						className="flex flex-col items-center gap-4 border-y border-rule px-8 pt-12 pb-14 text-center"
					>
						<span className="inline-flex size-14 items-center justify-center bg-secondary text-soft-foreground">
							<CalendarX2 aria-hidden="true" className="size-6" />
						</span>
						<h2 id="no-research-title" className="text-[26px] font-bold tracking-tight">
							{NO_RESEARCH_MESSAGE}
						</h2>
						<p className="max-w-[520px] text-[15px] leading-relaxed text-soft-foreground">
							Nothing is stored for {day} (today's Eastern slate is {data.today}). No research is inferred for missing
							dates.
						</p>
						{latest ? (
							<DayLink
								day={latest}
								className="mt-2 inline-flex min-h-11 items-center gap-2 bg-primary px-4 text-sm font-semibold text-primary-foreground no-underline hover:bg-primary/90 hover:text-primary-foreground"
							>
								See {dayLabel(latest, { weekday: "long", month: "short", day: "numeric" })}
								<ArrowRight aria-hidden="true" className="size-4" />
							</DayLink>
						) : null}
					</section>
				)}
				<RecentDays days={data.availableDays} DayLink={DayLink} />
				<DataDisclaimer />
			</div>
		);
	}

	const { feed } = document;
	const isHobby = document.kind === "hobby" || feed.hobby_release === true;
	const game =
		search.game === undefined ? undefined : feed.games.find((entry) => entry.game.id === String(search.game));

	if (game) {
		return (
			<div className="flex flex-col gap-4">
				<CriticalNotices document={document} day={day} />
				<MatchupView
					document={document}
					game={game}
					day={day}
					today={data.today}
					runtime={data.runtime}
					search={search}
					onSearch={onSearch}
				/>
			</div>
		);
	}

	const emptyMessage = isHobby
		? "No official NHL games for this Eastern date at data collection time."
		: "No upcoming regular-season games for this Eastern date at data collection time. Completed and in-progress games are intentionally excluded.";
	const inspect = (gameId: string, market: Market) =>
		onSearch({ game: Number(gameId), market, tab: "players" }, { hash: "section-player-intelligence" });
	const starts = feed.games.map((entry) => entry.game.start_utc).sort();
	const leads = [...leadCounts(feed).values()].reduce((sum, count) => sum + count, 0);
	const summary = feed.games.length
		? `${feed.games.length} ${feed.games.length === 1 ? "game" : "games"} · first puck drop ${easternClock(starts[0])} ET · ${leads} player ${leads === 1 ? "lead" : "leads"} worth a look`
		: "No games on this slate";

	return (
		<div className="flex flex-col gap-7 pt-4">
			<div className="flex flex-wrap items-end justify-between gap-6">
				<SlateHeading day={day} today={data.today} summary={summary} />
				<StatusPill document={document} day={day} today={data.today} />
			</div>
			<CriticalNotices document={document} day={day} />
			{dateStrip}
			<SlateOverview
				feed={feed}
				onOpenGame={(gameId) => onSearch({ game: Number(gameId), tab: "overview" }, { resetScroll: true })}
				emptyMessage={emptyMessage}
			/>
			<ShortlistSection
				feed={feed}
				market={search.shortlistMarket}
				minimum={search.min}
				onMarket={(shortlistMarket) => onSearch({ shortlistMarket })}
				onMinimum={(min) => onSearch({ min })}
				onInspect={inspect}
			/>
			<ValidationSection report={data.backtest} error={data.backtestError} />
			<SlateProvenance document={document} runtime={data.runtime} />
		</div>
	);
}
