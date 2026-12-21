import { addDays } from "@mainer/core/time";
import { CalendarDays, ChevronLeft, ChevronRight } from "lucide-react";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "#/components/ui/select";
import { dayLabel } from "#/lib/research";
import { cn } from "#/lib/utils";
import type { DayLinkComponent } from "./day-link";

/** Days shown around the selected one: five before, two after (the canvas' week strip). */
const BEFORE = 5;
const AFTER = 2;

function StoredDot({ stored }: { stored: boolean }) {
	return stored ? (
		<span className="size-[5px] rounded-full bg-brand" />
	) : (
		<span aria-hidden="true" className="size-[5px]" />
	);
}

/**
 * Week strip of Eastern dates: a dot marks days with stored research. Every
 * date is a link; a date without research shows its explicit empty state.
 */
export function DateStrip({
	day,
	today,
	availableDays,
	onDay,
	DayLink,
}: {
	day: string;
	today: string;
	availableDays: string[];
	onDay: (day: string) => void;
	DayLink: DayLinkComponent;
}) {
	const stored = new Set(availableDays);
	const days = Array.from({ length: BEFORE + AFTER + 1 }, (_, index) => addDays(day, index - BEFORE));
	const arrow =
		"inline-flex h-14 w-11 shrink-0 items-center justify-center text-muted-foreground no-underline hover:text-foreground";
	const options = availableDays.includes(day) ? availableDays : [day, ...availableDays];
	return (
		<nav aria-label="Pick a date" className="flex flex-wrap items-center gap-1 border-b border-rule">
			<DayLink day={addDays(day, -1)} className={arrow} aria-label="Previous day">
				<ChevronLeft aria-hidden="true" className="size-4" />
			</DayLink>
			{days.map((option) => {
				const selected = option === day;
				const has = stored.has(option);
				return (
					<DayLink
						key={option}
						day={option}
						aria-current={selected ? "date" : undefined}
						aria-label={`${dayLabel(option, { weekday: "long", month: "long", day: "numeric" })}${
							option === today ? " (today)" : ""
						}${has ? " · research stored" : " · no research stored"}`}
						className={cn(
							"flex h-14 w-[76px] flex-col items-center justify-center gap-0.5 no-underline hover:text-foreground",
							has ? "text-foreground" : "text-muted-foreground",
							selected && "w-[92px] shadow-[inset_0_-3px_0_var(--brand)]",
						)}
					>
						<span
							className={cn("text-xs", option === today ? "font-semibold text-brand" : has && "text-muted-foreground")}
						>
							{option === today ? "Today" : dayLabel(option, { weekday: "short" })}
						</span>
						<span className={cn("text-base tabular-nums", has || selected ? "font-semibold" : "font-medium")}>
							{selected || option === today
								? dayLabel(option, { weekday: "short", day: "numeric" })
								: dayLabel(option, { day: "numeric" })}
						</span>
						<StoredDot stored={has} />
					</DayLink>
				);
			})}
			<DayLink day={addDays(day, 1)} className={arrow} aria-label="Next day">
				<ChevronRight aria-hidden="true" className="size-4" />
			</DayLink>
			<div className="flex-1" />
			<span className="flex items-center gap-1.5 px-2 text-xs text-muted-foreground">
				<span aria-hidden="true" className="size-[5px] rounded-full bg-brand" />
				Research stored
			</span>
			<Select value={day} onValueChange={onDay}>
				<SelectTrigger
					id="slate-day"
					aria-label="Pick an Eastern date with stored research"
					className="min-h-11 border-0 bg-transparent px-2 font-medium shadow-none dark:bg-transparent"
				>
					<CalendarDays aria-hidden="true" className="text-foreground" />
					<SelectValue>Pick a date</SelectValue>
				</SelectTrigger>
				<SelectContent>
					{options.map((option) => (
						<SelectItem key={option} value={option}>
							{option}
							{option === today ? " (today)" : ""}
						</SelectItem>
					))}
				</SelectContent>
			</Select>
		</nav>
	);
}
