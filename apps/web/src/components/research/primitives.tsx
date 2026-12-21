import type { EvidenceTier, FormGame, Interest, Momentum, MomentumLevel } from "@mainer/core/schemas/derived";
import {
	ArrowLeftRight,
	ArrowRight,
	ChevronDown,
	ChevronRight,
	CircleDashed,
	Diamond,
	Eye,
	History,
	type LucideIcon,
	Minus,
	SignalHigh,
	SignalMedium,
	Sparkles,
	TrendingDown,
	TrendingUp,
	Triangle,
} from "lucide-react";
import type { ReactNode } from "react";
import { Badge } from "#/components/ui/badge";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "#/components/ui/collapsible";
import {
	EVIDENCE_TIERS,
	fixed,
	isNum,
	MOMENTUM_NAMES,
	meterWidth,
	safeInterest,
	safeMomentum,
	safeTier,
	signed,
	TIER_HELP,
	TIER_LABELS,
} from "#/lib/research";
import { cn } from "#/lib/utils";

/** Major page section: collapsible, open by default (the legacy `<details open>`). */
export function ResearchSection({
	id,
	title,
	description,
	aside,
	children,
	className,
}: {
	id: string;
	title: ReactNode;
	description?: ReactNode;
	aside?: ReactNode;
	children: ReactNode;
	className?: string;
}) {
	return (
		<Collapsible defaultOpen asChild>
			<section id={id} aria-labelledby={`${id}-title`} className={cn("rounded-xl border bg-card", className)}>
				<div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
					<div className="min-w-0">
						<h2 id={`${id}-title`} className="text-base font-semibold">
							<CollapsibleTrigger className="group inline-flex items-center gap-2 rounded-md text-left outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50">
								<ChevronDown
									aria-hidden="true"
									className="size-4 shrink-0 transition-transform group-data-[state=closed]:-rotate-90"
								/>
								{title}
							</CollapsibleTrigger>
						</h2>
						{description ? <p className="mt-0.5 pl-6 text-xs text-muted-foreground">{description}</p> : null}
					</div>
					{aside}
				</div>
				<CollapsibleContent className="px-4 pb-4">{children}</CollapsibleContent>
			</section>
		</Collapsible>
	);
}

/** Secondary disclosure (legacy `<details>`); closed unless `defaultOpen`. */
export function Disclosure({
	summary,
	defaultOpen = false,
	children,
	className,
}: {
	summary: ReactNode;
	defaultOpen?: boolean;
	children: ReactNode;
	className?: string;
}) {
	return (
		<Collapsible defaultOpen={defaultOpen} className={cn("text-sm", className)}>
			<CollapsibleTrigger className="group inline-flex items-center gap-1.5 rounded-md text-left text-sky-300 outline-none hover:underline focus-visible:ring-[3px] focus-visible:ring-ring/50">
				<ChevronRight
					aria-hidden="true"
					className="size-3.5 shrink-0 transition-transform group-data-[state=open]:rotate-90"
				/>
				{summary}
			</CollapsibleTrigger>
			<CollapsibleContent className="pt-2">{children}</CollapsibleContent>
		</Collapsible>
	);
}

export function Muted({ children, className }: { children: ReactNode; className?: string }) {
	return <p className={cn("text-xs text-muted-foreground", className)}>{children}</p>;
}

export function Warn({ children, className }: { children: ReactNode; className?: string }) {
	return <p className={cn("text-sm text-amber-300", className)}>{children}</p>;
}

/** Explicit "unavailable" text for a missing value; never a zero. */
export function Unavailable({ children = "Unavailable", title }: { children?: ReactNode; title?: string }) {
	return (
		<span className="text-muted-foreground" title={title} data-unavailable="">
			{children}
		</span>
	);
}

const TIER_ICONS: Record<EvidenceTier, LucideIcon> = {
	aligned: Sparkles,
	history: History,
	context: Diamond,
	mixed: Triangle,
};

const TIER_STYLES: Record<EvidenceTier, string> = {
	aligned: "border-emerald-700 bg-emerald-950 text-emerald-300",
	history: "border-sky-700 bg-sky-950 text-sky-300",
	context: "border-violet-700 bg-violet-950 text-violet-300",
	mixed: "border-amber-700 bg-amber-950 text-amber-300",
};

export function TierIcon({ tier }: { tier: unknown }) {
	const safe = safeTier(tier);
	const Icon = TIER_ICONS[safe];
	return (
		<Badge
			variant="outline"
			role="img"
			aria-label={`${TIER_LABELS[safe]}. ${TIER_HELP[safe]}`}
			title={TIER_HELP[safe]}
			tabIndex={0}
			className={cn("size-5 rounded-md p-0", TIER_STYLES[safe])}
		>
			<Icon aria-hidden="true" />
		</Badge>
	);
}

export function EvidenceLegend() {
	return (
		<div className="my-3 flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-muted-foreground">
			<strong className="text-foreground">Evidence key</strong>
			{EVIDENCE_TIERS.map((tier) => (
				<span key={tier} className="inline-flex items-center gap-1.5" title={TIER_HELP[tier]}>
					<TierIcon tier={tier} />
					<span>{TIER_LABELS[tier]}</span>
				</span>
			))}
		</div>
	);
}

const MOMENTUM_ICONS: Record<MomentumLevel, LucideIcon> = {
	rising: TrendingUp,
	declining: TrendingDown,
	stable: ArrowRight,
	mixed: ArrowLeftRight,
	unavailable: CircleDashed,
};

const MOMENTUM_STYLES: Record<MomentumLevel, string> = {
	rising: "border-emerald-700 bg-emerald-950 text-emerald-300",
	declining: "border-rose-700 bg-rose-950 text-rose-300",
	stable: "border-sky-700 bg-sky-950 text-sky-300",
	mixed: "border-amber-700 bg-amber-950 text-amber-300",
	unavailable: "border-border bg-muted text-muted-foreground",
};

export function MomentumBadge({ level, method }: { level: unknown; method?: string }) {
	const safe = safeMomentum(level);
	const Icon = MOMENTUM_ICONS[safe];
	return (
		<Badge
			variant="outline"
			className={cn("rounded-md", MOMENTUM_STYLES[safe])}
			title={method || "Observed changes only; not a prediction"}
		>
			<Icon role="img" aria-label={`Opportunity momentum: ${MOMENTUM_NAMES[safe]}`} />
			{MOMENTUM_NAMES[safe]}
		</Badge>
	);
}

/** Recent window minus prior window; unavailable indicators show a dash. */
export function MomentumReadout({ momentum }: { momentum: Momentum | null | undefined }) {
	if (!momentum) return null;
	const items: ReadonlyArray<readonly [keyof Momentum["changes"], string, string]> = [
		["total_toi", "TOI", "m"],
		["pp_toi", "PP", "m"],
		["shots", "Shots", "/g"],
	];
	return (
		<div
			className="mt-2 flex flex-wrap gap-x-3 text-[11px] text-muted-foreground"
			title="Recent window minus prior window; unavailable indicators are omitted"
		>
			{items.map(([key, name, unit]) => {
				const value = momentum.changes[key];
				return (
					<span key={key}>
						{name} {isNum(value) ? `${signed(value, 1)}${unit}` : "—"}
					</span>
				);
			})}
		</div>
	);
}

const INTEREST_ICONS = {
	strong: SignalHigh,
	mixed: SignalMedium,
	watch: Eye,
	neutral: Minus,
	unavailable: CircleDashed,
} as const;

const INTEREST_STYLES = {
	strong: "border-emerald-700 bg-emerald-950 text-emerald-300",
	mixed: "border-amber-700 bg-amber-950 text-amber-300",
	watch: "border-sky-700 bg-sky-950 text-sky-300",
	neutral: "border-border bg-muted text-muted-foreground",
	unavailable: "border-border bg-muted text-muted-foreground",
} as const;

export function InterestBadge({ interest, className }: { interest: Interest | null | undefined; className?: string }) {
	const level = safeInterest(interest?.level);
	const label = interest?.label || "Data incomplete";
	const Icon = INTEREST_ICONS[level];
	return (
		<Badge variant="outline" className={cn("rounded-md", INTEREST_STYLES[level], className)}>
			<Icon role="img" aria-label={`Review interest: ${level}`} />
			{label}
		</Badge>
	);
}

export function TeamLogo({
	code,
	src,
	road = false,
}: {
	code: string;
	src: string | null | undefined;
	road?: boolean;
}) {
	return (
		<div className={cn("flex min-w-0 items-center gap-2 font-bold", road && "flex-row-reverse")}>
			{src ? <img src={src} alt={`${code} team logo`} className="size-9 shrink-0 object-contain" /> : null}
			<span>{code}</span>
		</div>
	);
}

const FORM_STYLES: Record<FormGame["result"], string> = {
	W: "bg-emerald-950 text-emerald-300",
	L: "bg-rose-950 text-rose-300",
	OTL: "bg-amber-950 text-amber-200",
};

/** Verified team form, oldest to newest. Fewer than 10 verified games renders as incomplete. */
export function FormStrip({
	items,
	code,
	count,
}: {
	items: FormGame[] | null | undefined;
	code: string;
	count: 5 | 10;
}) {
	if (!items || items.length < 10) {
		return (
			<div className="my-1 flex items-center gap-2 text-xs">
				<span className="min-w-20 text-muted-foreground">
					{code} L{count}
				</span>
				<span className="text-muted-foreground">Unverified or incomplete</span>
			</div>
		);
	}
	const subset = items.slice(-count);
	const record = { W: 0, L: 0, OTL: 0 };
	for (const item of subset) record[item.result] += 1;
	return (
		<div className="my-1 flex flex-nowrap items-center gap-1 text-xs">
			<span className="min-w-20 whitespace-nowrap text-muted-foreground">
				{code} L{count} · {record.W}-{record.L}-{record.OTL}
			</span>
			{subset.map((game) => {
				const detail = `${game.date} vs ${game.opponent} · ${game.score} (${game.finish})`;
				return (
					<span
						key={game.game_id}
						data-form-token={game.result}
						title={detail}
						role="img"
						aria-label={`${game.result === "OTL" ? "Overtime loss" : game.result === "W" ? "Win" : "Loss"}: ${detail}`}
						className={cn(
							"inline-flex h-5 w-6 items-center justify-center rounded text-[10px] font-bold",
							FORM_STYLES[game.result],
						)}
					>
						{game.result === "OTL" ? "OT" : game.result}
					</span>
				);
			})}
		</div>
	);
}

/** Fixed-scale horizontal meter; a missing value draws an empty bar and says so. */
export function Meter({
	label,
	value,
	max,
	digits,
	tone = "for",
	ariaLabel = label,
	missing = "—",
}: {
	label: string;
	value: number | null;
	max: number;
	digits: number;
	tone?: "for" | "against";
	ariaLabel?: string;
	missing?: string;
}) {
	const width = meterWidth(value, max);
	return (
		<div className="mt-2">
			<div className="flex justify-between gap-2 text-xs">
				<span className="text-muted-foreground">{label}</span>
				<strong className={cn("tabular-nums", value === null && "font-normal text-muted-foreground")}>
					{fixed(value, digits, missing)}
				</strong>
			</div>
			<div
				className="mt-1 h-1.5 overflow-hidden rounded bg-muted"
				role="img"
				aria-label={`${ariaLabel}: ${value === null ? "unavailable" : value.toFixed(digits)}`}
			>
				<div
					className={cn("h-full rounded", tone === "for" ? "bg-sky-400" : "bg-orange-400")}
					style={{ width: `${width}%` }}
				/>
			</div>
		</div>
	);
}

export function ExternalLink({ href, children }: { href: string; children: ReactNode }) {
	return (
		<a href={href} target="_blank" rel="noopener noreferrer" className="text-sky-300 underline underline-offset-2">
			{children}
		</a>
	);
}
