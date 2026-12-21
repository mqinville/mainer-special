import type { MatchupGame, TeamWindow } from "@mainer/core/schemas/derived";
import { ArrowRight } from "lucide-react";
import { ResearchSection, SegmentedControl } from "#/components/research/primitives";
import { fixed, meterWidth, PROTECTED_METRICS, verifiedRate } from "#/lib/research";
import { cn } from "#/lib/utils";

type Window = "l5" | "l10";
const WINDOWS: ReadonlyArray<readonly [Window, string]> = [
	["l5", "Last 5"],
	["l10", "Last 10"],
];

/** Conceded metrics, where the lower rate is the better side. */
const AGAINST = new Set<keyof TeamWindow>(["xga60", "ca60", "fa60", "hda60"]);

/** "away" | "home" for the better side at 2 decimals; null when level or either side is missing. */
function betterSide(away: number | null, home: number | null, key: keyof TeamWindow): "away" | "home" | null {
	if (away === null || home === null || away.toFixed(2) === home.toFixed(2)) return null;
	return away > home !== AGAINST.has(key) ? "away" : "home";
}

function Bar({
	value,
	max,
	better,
	side,
}: {
	value: number | null;
	max: number;
	better: boolean;
	side: "away" | "home";
}) {
	return (
		<div className={cn("flex items-center gap-2.5", side === "away" && "flex-row-reverse")}>
			<div className={cn("flex h-2.5 flex-1", side === "away" && "justify-end")}>
				<div className={better ? "bg-brand" : "bg-accent"} style={{ width: `${meterWidth(value, max)}%` }} />
			</div>
			<span
				className={cn(
					"w-11 tabular-nums",
					side === "away" ? "text-left" : "text-right",
					better ? "font-bold" : "text-muted-foreground",
				)}
			>
				{fixed(value, 2)}
			</span>
		</div>
	);
}

/** Both teams' 5v5 rates as mirrored bars on the fixed lens scales; the better side is highlighted. */
export function CompareBars({
	game,
	window,
	onWindow,
	onAllStats,
}: {
	game: MatchupGame;
	window: Window;
	onWindow: (window: Window) => void;
	onAllStats: () => void;
}) {
	const { away, home } = game.game;
	const awayData = game.away_team?.[window];
	const homeData = game.home_team?.[window];
	return (
		<ResearchSection
			id="compare-5v5"
			size="md"
			className="border-t border-rule pt-8"
			title="How they compare at 5-on-5"
			description="Per 60 minutes, on fixed common scales. The highlighted bar is the better side on each line."
			aside={<SegmentedControl label="Time window" value={window} options={WINDOWS} onChange={onWindow} />}
		>
			<div className="flex flex-col gap-3.5">
				<div className="grid grid-cols-[minmax(0,1fr)_minmax(120px,180px)_minmax(0,1fr)] gap-4 text-xs font-semibold text-muted-foreground">
					<span>{away}</span>
					<span />
					<span className="text-right">{home}</span>
				</div>
				{!awayData || !homeData ? (
					<p className="text-sm text-warning-foreground">
						{[!awayData ? away : null, !homeData ? home : null].filter(Boolean).join(" and ")} {window.toUpperCase()}{" "}
						5v5 team window unavailable. No values inferred.
					</p>
				) : null}
				{PROTECTED_METRICS.map(([key, label, max]) => {
					const a = verifiedRate(awayData, key);
					const h = verifiedRate(homeData, key);
					const better = betterSide(a, h, key);
					return (
						<div
							key={key}
							className="grid grid-cols-[minmax(0,1fr)_minmax(120px,180px)_minmax(0,1fr)] items-center gap-4"
						>
							<Bar value={a} max={max} better={better === "away"} side="away" />
							<div className="text-center text-[13px] leading-tight text-foreground/90">
								{label}
								{AGAINST.has(key) ? (
									<span className="block text-[11px] text-muted-foreground">lower is better</span>
								) : null}
							</div>
							<Bar value={h} max={max} better={better === "home"} side="home" />
						</div>
					);
				})}
				<button
					type="button"
					onClick={onAllStats}
					className="inline-flex min-h-11 items-center gap-1.5 self-start text-sm font-semibold text-brand outline-none hover:underline focus-visible:ring-[3px] focus-visible:ring-ring/50"
				>
					All team stats, L5 and L10
					<ArrowRight aria-hidden="true" className="size-4" />
				</button>
			</div>
		</ResearchSection>
	);
}
