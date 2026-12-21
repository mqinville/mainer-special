import type { Market } from "@mainer/core/schemas/derived";
import { CalendarX2, TriangleAlert } from "lucide-react";
import type { ComponentType, ReactNode } from "react";
import { DataDisclaimer } from "#/components/research/disclaimer";
import { Alert, AlertDescription, AlertTitle } from "#/components/ui/alert";
import { Label } from "#/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "#/components/ui/select";
import type { SlatePageData } from "#/lib/documents";
import type { SlateSearch } from "#/lib/search";
import { InterpretationSection } from "./interpretation";
import { MatchupLensSection } from "./lens";
import { LineupsSection } from "./lineups";
import { SelectedMatchupSection } from "./matchup-form";
import { SlateOverview } from "./overview";
import { PlayerIntelSection } from "./player-intel";
import { PressureSection } from "./pressure";
import { SlateProvenance } from "./provenance";
import { ShortlistSection } from "./shortlist";
import { SlateMeta, SlateStatus } from "./status";
import { ValidationSection } from "./validation";

export type DayLinkComponent = ComponentType<{ day: string; children: ReactNode }>;

/** Router-free fallback so the view renders standalone (tests, static render). */
function AnchorDayLink({ day, children }: { day: string; children: ReactNode }) {
	return (
		<a href={`/slate/${day}`} className="text-sky-300 underline underline-offset-2">
			{children}
		</a>
	);
}

export const NO_RESEARCH_MESSAGE = "No research stored for this Eastern date";

function DayLinks({ days, DayLink }: { days: string[]; DayLink: DayLinkComponent }) {
	if (!days.length)
		return <p className="text-sm text-muted-foreground">No research is stored for any Eastern date yet.</p>;
	return (
		<nav aria-label="Eastern dates with stored research" className="mt-2">
			<ul className="flex flex-wrap gap-2 text-sm">
				{days.map((day) => (
					<li key={day}>
						<DayLink day={day}>{day}</DayLink>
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
	onSearch: (patch: Partial<SlateSearch>, options?: { replace?: boolean; hash?: string }) => void;
	onDay: (day: string) => void;
	DayLink?: DayLinkComponent;
}

export function SlateView({ data, search, onSearch, onDay, DayLink = AnchorDayLink }: SlateViewProps) {
	const { document, day } = data;
	const dayPicker = (
		<div className="flex items-center gap-2">
			<Label htmlFor="slate-day" className="text-xs text-muted-foreground">
				Eastern date
			</Label>
			<Select value={day} onValueChange={onDay}>
				<SelectTrigger id="slate-day" size="sm">
					<SelectValue>{day}</SelectValue>
				</SelectTrigger>
				<SelectContent>
					{(data.availableDays.includes(day) ? data.availableDays : [day, ...data.availableDays]).map((option) => (
						<SelectItem key={option} value={option}>
							{option}
							{option === data.today ? " (today)" : ""}
						</SelectItem>
					))}
				</SelectContent>
			</Select>
		</div>
	);

	if (!document) {
		return (
			<div className="grid gap-4">
				<header className="flex flex-wrap items-center justify-between gap-3">
					<h1 className="text-2xl font-bold">
						Matchups <span className="text-muted-foreground">· {day}</span>
					</h1>
					{dayPicker}
				</header>
				{data.documentError ? (
					<Alert role="status" className="border-amber-800 bg-amber-950/40 text-amber-200">
						<TriangleAlert aria-hidden="true" />
						<AlertTitle>Stored research for {day} is unavailable</AlertTitle>
						<AlertDescription className="text-amber-200/90">{data.documentError}</AlertDescription>
					</Alert>
				) : (
					<Alert role="status" data-no-research="">
						<CalendarX2 aria-hidden="true" />
						<AlertTitle>{NO_RESEARCH_MESSAGE}</AlertTitle>
						<AlertDescription>
							Nothing is stored for {day} (today's Eastern slate is {data.today}). No research is inferred for missing
							dates. Stored dates:
						</AlertDescription>
					</Alert>
				)}
				<DayLinks days={data.availableDays} DayLink={DayLink} />
				<DataDisclaimer />
			</div>
		);
	}

	const { feed } = document;
	const isHobby = document.kind === "hobby" || feed.hobby_release === true;
	const game = feed.games.find((entry) => entry.game.id === String(search.game)) ?? feed.games[0];
	const emptyMessage = isHobby
		? "No official NHL games for this Eastern date at data collection time."
		: "No upcoming regular-season games for this Eastern date at data collection time. Completed and in-progress games are intentionally excluded.";
	const inspect = (gameId: string, market: Market) =>
		onSearch({ game: Number(gameId), market }, { hash: "section-player-intelligence" });

	return (
		<div className="grid gap-3">
			<header className="flex flex-wrap items-end justify-between gap-3">
				<div>
					<h1 className="text-2xl font-bold">
						Matchups <span className="text-muted-foreground">· {feed.slate_date_eastern}</span>
					</h1>
					<SlateMeta feed={feed} />
				</div>
				{dayPicker}
			</header>
			<SlateStatus document={document} day={day} today={data.today} />
			<SlateOverview
				feed={feed}
				selectedId={game?.game.id ?? null}
				onSelectGame={(gameId) => onSearch({ game: Number(gameId) })}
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
			{game ? (
				<>
					<SelectedMatchupSection game={game} />
					{isHobby ? <LineupsSection feed={feed} game={game} /> : null}
					<MatchupLensSection game={game} />
					<InterpretationSection feed={feed} game={game} showCoaching={!isHobby} />
					<PlayerIntelSection feed={feed} game={game} filters={search} onFilters={onSearch} />
					<PressureSection game={game} />
				</>
			) : (
				<section
					id="section-player-intelligence"
					className="rounded-xl border bg-card p-4 text-sm text-muted-foreground"
					data-empty-slate=""
				>
					{emptyMessage}
				</section>
			)}
			<ValidationSection report={data.backtest} error={data.backtestError} />
			<SlateProvenance document={document} runtime={data.runtime} />
		</div>
	);
}
