import type { Market, MatchupFeed, MatchupGame } from "@mainer/core/schemas/derived";
import { ArrowLeft } from "lucide-react";
import { DataDisclaimer } from "#/components/research/disclaimer";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "#/components/ui/tabs";
import type { SlateDocument } from "#/lib/documents";
import { dayLabel } from "#/lib/research";
import type { MatchupTab, SlateSearch } from "#/lib/search";
import { CompareBars } from "./compare-bars";
import { InterpretationSection } from "./interpretation";
import { LastFiveTable } from "./last-five";
import { MatchupLensSection } from "./lens";
import { LineupsSection } from "./lineups";
import { AboutThisData, GoaliesOnRoster, PlayersToWatch } from "./matchup-aside";
import { MatchupHero } from "./matchup-hero";
import { PlayerIntelSection } from "./player-intel";
import { PressureSection } from "./pressure";
import { SlateProvenance } from "./provenance";
import { SlateStatus } from "./status";
import { TeamProfileSection } from "./team-profile";

type OnSearch = (
	patch: Partial<SlateSearch>,
	options?: { replace?: boolean; hash?: string; resetScroll?: boolean },
) => void;

const TAB_LABELS: Record<MatchupTab, string> = {
	overview: "Overview",
	players: "Players",
	lineups: "Lineups",
	stats: "Team stats",
	sources: "Sources",
};

const TRIGGER =
	"h-auto min-h-11 flex-none px-3.5 py-3 text-sm font-medium text-muted-foreground data-[state=active]:font-semibold data-[state=active]:text-foreground group-data-[orientation=horizontal]/tabs:after:bottom-[-1px] after:bg-brand";

function OverviewTab({
	feed,
	game,
	generatedAt,
	search,
	onSearch,
	showCoaching,
}: {
	feed: MatchupFeed;
	game: MatchupGame;
	generatedAt: string;
	search: SlateSearch;
	onSearch: OnSearch;
	showCoaching: boolean;
}) {
	const toTab = (tab: MatchupTab, patch: Partial<SlateSearch> = {}) => onSearch({ ...patch, tab });
	return (
		<div className="flex flex-wrap items-start gap-6">
			<div className="flex min-w-0 flex-[999_1_560px] flex-col gap-6">
				<InterpretationSection feed={feed} game={game} showCoaching={showCoaching} />
				<CompareBars
					game={game}
					window={search.lens}
					onWindow={(lens) => onSearch({ lens }, { replace: true })}
					onAllStats={() => toTab("stats")}
				/>
				<LastFiveTable game={game} />
			</div>
			<div className="flex min-w-0 flex-[1_1_320px] flex-col gap-4">
				<PlayersToWatch
					feed={feed}
					game={game}
					onInspect={(market: Market) => toTab("players", { market })}
					onAllPlayers={() => toTab("players")}
				/>
				<GoaliesOnRoster feed={feed} game={game} />
				<AboutThisData feed={feed} game={game} generatedAt={generatedAt} onSources={() => toTab("sources")} />
			</div>
		</div>
	);
}

/** One game, one click in from the slate: hero, then Overview · Players · Lineups · Team stats · Sources. */
export function MatchupView({
	document,
	game,
	day,
	today,
	runtime,
	search,
	onSearch,
}: {
	document: SlateDocument;
	game: MatchupGame;
	day: string;
	today: string;
	runtime: string;
	search: SlateSearch;
	onSearch: OnSearch;
}) {
	const { feed, hobby } = document;
	const isHobby = document.kind === "hobby" || feed.hobby_release === true;
	const tabs = (Object.keys(TAB_LABELS) as MatchupTab[]).filter((tab) => tab !== "lineups" || isHobby);
	const tab = tabs.includes(search.tab) ? search.tab : "overview";
	return (
		<div className="flex flex-col gap-6">
			<button
				type="button"
				onClick={() => onSearch({ game: undefined, tab: "overview" }, { resetScroll: true })}
				className="inline-flex min-h-11 items-center gap-1.5 self-start text-sm font-medium text-soft-foreground outline-none hover:text-foreground focus-visible:ring-[3px] focus-visible:ring-ring/50"
			>
				<ArrowLeft aria-hidden="true" className="size-4" />
				{dayLabel(feed.slate_date_eastern, { weekday: "long" })}'s slate
			</button>
			<MatchupHero game={game} />
			<Tabs value={tab} onValueChange={(value) => onSearch({ tab: value as MatchupTab })} className="gap-6">
				<TabsList
					variant="line"
					aria-label="Matchup sections"
					className="w-full flex-wrap justify-start gap-1 border-b p-0 group-data-[orientation=horizontal]/tabs:h-auto"
				>
					{tabs.map((key) => (
						<TabsTrigger key={key} value={key} className={TRIGGER}>
							{TAB_LABELS[key]}
						</TabsTrigger>
					))}
				</TabsList>
				<TabsContent value="overview">
					<OverviewTab
						feed={feed}
						game={game}
						generatedAt={hobby?.generated_at_utc ?? feed.generated_at_utc}
						search={search}
						onSearch={onSearch}
						showCoaching={!isHobby}
					/>
				</TabsContent>
				<TabsContent value="players">
					<PlayerIntelSection feed={feed} game={game} filters={search} onFilters={onSearch} />
				</TabsContent>
				{isHobby ? (
					<TabsContent value="lineups">
						<LineupsSection feed={feed} game={game} />
					</TabsContent>
				) : null}
				<TabsContent value="stats" className="flex flex-col gap-10">
					<TeamProfileSection game={game} />
					<MatchupLensSection game={game} />
					<PressureSection game={game} />
				</TabsContent>
				<TabsContent value="sources" className="flex flex-col gap-8">
					<section aria-labelledby="coverage-title" className="flex flex-col gap-4">
						<h2 id="coverage-title" className="text-[22px] leading-tight font-bold tracking-tight">
							Coverage and status
						</h2>
						<SlateStatus document={document} day={day} today={today} />
					</section>
					<SlateProvenance document={document} runtime={runtime} disclaimer={false} />
				</TabsContent>
			</Tabs>
			<footer className="border-t pt-6">
				<DataDisclaimer />
			</footer>
		</div>
	);
}
