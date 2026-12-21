import { ArrowRight, CalendarX2 } from "lucide-react";
import type { ReactNode } from "react";
import { Alert, AlertDescription, AlertTitle } from "#/components/ui/alert";
import type { SlatePageData } from "#/lib/documents";
import { dayLabel } from "#/lib/research";
import type { DayLinkComponent } from "./day-link";

export const NO_RESEARCH_MESSAGE = "No research stored for this Eastern date";

/** Props every day-scoped page view shares. */
export interface DayPageViewProps {
	data: SlatePageData;
	onDay: (day: string) => void;
	DayLink?: DayLinkComponent;
}

/** "Today's <noun>" for today's slate, else "<Weekday>'s <noun>". */
export function dayTitle(day: string, today: string, noun: string): ReactNode {
	return (
		<>
			{day === today ? "Today's " : `${dayLabel(day, { weekday: "long" })}'s `}
			<em className="text-brand italic">{noun}</em>
		</>
	);
}

/** Eyebrow date, page title and a one-line summary. */
export function DayHeading({
	day,
	title,
	eyebrow,
	summary,
}: {
	day: string;
	title: ReactNode;
	eyebrow?: ReactNode;
	summary?: ReactNode;
}) {
	return (
		<div className="flex flex-col gap-2">
			<p className="text-sm font-medium text-muted-foreground">
				{eyebrow ?? dayLabel(day, { weekday: "long", month: "long", day: "numeric" })} · Eastern time
			</p>
			<h1 className="text-[44px] leading-[1.05] font-extrabold tracking-[-0.025em]">{title}</h1>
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

/** Explicit state for a day without (valid) stored research, with links to stored days. */
export function NoResearch({ data, DayLink }: { data: SlatePageData; DayLink: DayLinkComponent }) {
	const { day } = data;
	const latest = data.availableDays.find((option) => option !== day);
	return (
		<>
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
		</>
	);
}
