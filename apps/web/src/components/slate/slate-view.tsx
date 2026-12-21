import { DataDisclaimer } from "#/components/research/disclaimer";
import { easternClock } from "#/lib/research";
import type { SlateSearch } from "#/lib/search";
import { DateStrip } from "./date-strip";
import { anchorDayLink } from "./day-link";
import { DayHeading, type DayPageViewProps, dayTitle, NoResearch } from "./day-page";
import { MatchupView } from "./matchup-view";
import { leadCounts, SlateOverview } from "./overview";
import { SlateProvenance } from "./provenance";
import { CriticalNotices, StatusPill } from "./status";

export type { DayLinkComponent } from "./day-link";

const SlateDayLink = anchorDayLink("slate");

export interface SlateViewProps extends DayPageViewProps {
	search: SlateSearch;
	/** Merge a search-param patch into the URL. */
	onSearch: (
		patch: Partial<SlateSearch>,
		options?: { replace?: boolean; hash?: string; resetScroll?: boolean },
	) => void;
}

/** The slate page: date strip and game cards or, with `?game=`, that game's tabbed matchup view. */
export function SlateView({ data, search, onSearch, onDay, DayLink = SlateDayLink }: SlateViewProps) {
	const { document, day } = data;
	const dateStrip = (
		<DateStrip day={day} today={data.today} availableDays={data.availableDays} onDay={onDay} DayLink={DayLink} />
	);

	if (!document) {
		return (
			<div className="flex flex-col gap-7 pt-4">
				<DayHeading day={day} title={dayTitle(day, data.today, "slate")} />
				{dateStrip}
				<NoResearch data={data} DayLink={DayLink} />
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
	const starts = feed.games.map((entry) => entry.game.start_utc).sort();
	const leads = [...leadCounts(feed).values()].reduce((sum, count) => sum + count, 0);
	const summary = feed.games.length
		? `${feed.games.length} ${feed.games.length === 1 ? "game" : "games"} · first puck drop ${easternClock(starts[0])} ET · ${leads} player ${leads === 1 ? "lead" : "leads"} worth a look`
		: "No games on this slate";

	return (
		<div className="flex flex-col gap-7 pt-4">
			<div className="flex flex-wrap items-end justify-between gap-6">
				<DayHeading day={day} title={dayTitle(day, data.today, "slate")} summary={summary} />
				<StatusPill document={document} day={day} today={data.today} />
			</div>
			<CriticalNotices document={document} day={day} />
			{dateStrip}
			<SlateOverview
				feed={feed}
				onOpenGame={(gameId) => onSearch({ game: Number(gameId), tab: "overview" }, { resetScroll: true })}
				emptyMessage={emptyMessage}
			/>
			<SlateProvenance document={document} runtime={data.runtime} />
		</div>
	);
}
