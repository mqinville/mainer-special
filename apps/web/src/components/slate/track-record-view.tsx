import { DataDisclaimer } from "#/components/research/disclaimer";
import { dayLabel } from "#/lib/research";
import { DateStrip } from "./date-strip";
import { anchorDayLink } from "./day-link";
import { DayHeading, type DayPageViewProps } from "./day-page";
import { ValidationSection } from "./validation";

const TrackRecordDayLink = anchorDayLink("track-record");

/** The track-record page: the latest prospective screening audit through one Eastern date. */
export function TrackRecordView({ data, onDay, DayLink = TrackRecordDayLink }: DayPageViewProps) {
	const { day, backtest } = data;
	return (
		<div className="flex flex-col gap-7 pt-4">
			<DayHeading
				day={day}
				eyebrow={`Through ${dayLabel(day, { weekday: "long", month: "long", day: "numeric" })}`}
				title={
					<>
						Track <em className="text-brand italic">record</em>
					</>
				}
				summary={
					backtest
						? `Frozen pregame leads checked against final games · audit through ${backtest.through_date}`
						: undefined
				}
			/>
			<DateStrip day={day} today={data.today} availableDays={data.availableDays} onDay={onDay} DayLink={DayLink} />
			<ValidationSection report={backtest} error={data.backtestError} />
			<DataDisclaimer />
		</div>
	);
}
