import type { Market } from "@mainer/core/schemas/derived";
import { DataDisclaimer } from "#/components/research/disclaimer";
import type { LeadsSearch } from "#/lib/search";
import { DateStrip } from "./date-strip";
import { anchorDayLink } from "./day-link";
import { DayHeading, type DayPageViewProps, dayTitle, NoResearch } from "./day-page";
import { leadCounts } from "./overview";
import { SlateProvenance } from "./provenance";
import { ShortlistSection } from "./shortlist";
import { CriticalNotices, StatusPill } from "./status";

const LeadsDayLink = anchorDayLink("leads");

export interface LeadsViewProps extends DayPageViewProps {
	search: LeadsSearch;
	/** Merge a search-param patch into the URL. */
	onSearch: (patch: Partial<LeadsSearch>) => void;
	/** Open the lead's game on the slate page, on its players tab. */
	onInspect: (gameId: string, market: Market) => void;
}

/** The player-leads page: the slate-wide daily shortlist for one Eastern date. */
export function LeadsView({ data, search, onSearch, onInspect, onDay, DayLink = LeadsDayLink }: LeadsViewProps) {
	const { document, day } = data;
	const title = dayTitle(day, data.today, "player leads");
	const dateStrip = (
		<DateStrip day={day} today={data.today} availableDays={data.availableDays} onDay={onDay} DayLink={DayLink} />
	);

	if (!document) {
		return (
			<div className="flex flex-col gap-7 pt-4">
				<DayHeading day={day} title={title} />
				{dateStrip}
				<NoResearch data={data} DayLink={DayLink} />
				<DataDisclaimer />
			</div>
		);
	}

	const { feed } = document;
	const leads = [...leadCounts(feed).values()].reduce((sum, count) => sum + count, 0);
	const summary = feed.games.length
		? `${leads} player ${leads === 1 ? "lead" : "leads"} across ${feed.games.length} ${feed.games.length === 1 ? "game" : "games"}`
		: "No games on this slate";

	return (
		<div className="flex flex-col gap-7 pt-4">
			<div className="flex flex-wrap items-end justify-between gap-6">
				<DayHeading day={day} title={title} summary={summary} />
				<StatusPill document={document} day={day} today={data.today} />
			</div>
			<CriticalNotices document={document} day={day} />
			{dateStrip}
			<ShortlistSection
				feed={feed}
				market={search.market}
				minimum={search.min}
				onMarket={(market) => onSearch({ market })}
				onMinimum={(min) => onSearch({ min })}
				onInspect={onInspect}
			/>
			<SlateProvenance document={document} runtime={data.runtime} />
		</div>
	);
}
