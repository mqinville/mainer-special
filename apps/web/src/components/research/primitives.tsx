import type { EvidenceTier, FormGame, Interest, Momentum, MomentumLevel } from "@mainer/core/schemas/derived";
import {
	ArrowLeftRight,
	ArrowRight,
	Check,
	ChevronRight,
	CircleDashed,
	CircleDot,
	Diamond,
	History,
	type LucideIcon,
	Minus,
	Sparkles,
	TrendingDown,
	TrendingUp,
	Triangle,
	TriangleAlert,
} from "lucide-react";
import type { ReactNode } from "react";
import { Badge } from "#/components/ui/badge";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "#/components/ui/collapsible";
import {
	EVIDENCE_TIERS,
	fixed,
	formRecord,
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

/** Page section: heading, optional one-line description and a right-aligned aside (filters, counts). */
export function ResearchSection({
	id,
	title,
	description,
	aside,
	children,
	className,
	size = "lg",
}: {
	id: string;
	title: ReactNode;
	description?: ReactNode;
	aside?: ReactNode;
	children: ReactNode;
	className?: string;
	/** `lg` for page-level sections, `md` for sections inside a matchup tab. */
	size?: "lg" | "md";
}) {
	return (
		<section id={id} aria-labelledby={`${id}-title`} className={cn("flex min-w-0 flex-col gap-4", className)}>
			<div className="flex flex-wrap items-end justify-between gap-4">
				<div className="flex min-w-0 flex-col gap-1.5">
					<h2
						id={`${id}-title`}
						className={cn("font-bold tracking-tight", size === "lg" ? "text-2xl" : "text-[22px] leading-tight")}
					>
						{title}
					</h2>
					{description ? <p className="text-sm text-muted-foreground">{description}</p> : null}
				</div>
				{aside}
			</div>
			<div className="min-w-0">{children}</div>
		</section>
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
			<CollapsibleTrigger className="group inline-flex min-h-11 items-center gap-1.5 text-left font-semibold text-brand outline-none hover:underline focus-visible:ring-[3px] focus-visible:ring-ring/50">
				<ChevronRight
					aria-hidden="true"
					className="size-4 shrink-0 transition-transform group-data-[state=open]:rotate-90"
				/>
				{summary}
			</CollapsibleTrigger>
			<CollapsibleContent className="pt-2">{children}</CollapsibleContent>
		</Collapsible>
	);
}

export function Muted({ children, className }: { children: ReactNode; className?: string }) {
	return <p className={cn("text-xs leading-relaxed text-muted-foreground", className)}>{children}</p>;
}

export function Warn({ children, className }: { children: ReactNode; className?: string }) {
	return <p className={cn("text-sm text-warning-foreground", className)}>{children}</p>;
}

/** Caveat line with a warning icon (unconfirmed goalies, limitations, suppressed screening). */
export function Caveat({ children, className }: { children: ReactNode; className?: string }) {
	return (
		<div className={cn("flex items-start gap-2.5 text-[13px] leading-normal text-warning-foreground", className)}>
			<TriangleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
			<div>{children}</div>
		</div>
	);
}

/** Explicit "unavailable" text for a missing value; never a zero. */
export function Unavailable({ children = "Unavailable", title }: { children?: ReactNode; title?: string }) {
	return (
		<span className="text-muted-foreground" title={title} data-unavailable="">
			{children}
		</span>
	);
}

/** Small square label: counts and plain tags next to a signal badge. */
export function Chip({ children, className, title }: { children: ReactNode; className?: string; title?: string }) {
	return (
		<span
			title={title}
			className={cn(
				"inline-flex items-center gap-1.5 bg-secondary px-2.5 py-1 text-xs font-semibold text-soft-foreground",
				className,
			)}
		>
			{children}
		</span>
	);
}

/** Label over a large number, on the page ground (player detail, audit summary). */
export function StatTile({ label, children, className }: { label: string; children: ReactNode; className?: string }) {
	return (
		<div className={cn("min-w-0 bg-background p-3", className)}>
			<div className="text-xs text-muted-foreground">{label}</div>
			<div className="text-[22px] font-bold tabular-nums">{children}</div>
		</div>
	);
}

/** Pressed-button group used for every filter on the slate (markets, windows). */
export function SegmentedControl<T extends string>({
	label,
	value,
	options,
	onChange,
	className,
}: {
	label: string;
	value: T;
	options: ReadonlyArray<readonly [T, string]>;
	onChange: (value: T) => void;
	className?: string;
}) {
	return (
		<fieldset className={cn("m-0 inline-flex min-w-0 flex-wrap gap-0.5 border-0 bg-muted p-1", className)}>
			<legend className="sr-only">{label}</legend>
			{options.map(([key, text]) => {
				const active = key === value;
				return (
					<button
						key={key}
						type="button"
						aria-pressed={active}
						onClick={() => onChange(key)}
						className={cn(
							"min-h-9 px-3 text-[13px] font-medium text-muted-foreground outline-none hover:text-foreground focus-visible:ring-[3px] focus-visible:ring-ring/50",
							active && "bg-accent font-semibold text-foreground",
						)}
					>
						{text}
					</button>
				);
			})}
		</fieldset>
	);
}

const TIER_ICONS: Record<EvidenceTier, LucideIcon> = {
	aligned: Sparkles,
	history: History,
	context: Diamond,
	mixed: Triangle,
};

const TIER_STYLES: Record<EvidenceTier, string> = {
	aligned: "bg-positive text-positive-foreground",
	history: "bg-info text-info-foreground",
	context: "bg-secondary text-soft-foreground",
	mixed: "bg-caution text-caution-foreground",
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
			className={cn("size-5 border-0 p-0", TIER_STYLES[safe])}
		>
			<Icon aria-hidden="true" />
		</Badge>
	);
}

export function EvidenceLegend() {
	return (
		<div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-muted-foreground">
			<strong className="font-semibold text-foreground">Evidence key</strong>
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

const MOMENTUM_TEXT: Record<MomentumLevel, string> = {
	rising: "text-positive-foreground",
	declining: "text-negative-foreground",
	stable: "text-soft-foreground",
	mixed: "text-caution-foreground",
	unavailable: "text-muted-foreground",
};

const MOMENTUM_FILL: Record<MomentumLevel, string> = {
	rising: "bg-positive",
	declining: "bg-negative",
	stable: "bg-secondary",
	mixed: "bg-caution",
	unavailable: "bg-secondary",
};

/** Opportunity momentum as a filled tag (compact lists). */
export function MomentumBadge({ level, method }: { level: unknown; method?: string }) {
	const safe = safeMomentum(level);
	const Icon = MOMENTUM_ICONS[safe];
	return (
		<Badge
			variant="outline"
			className={cn("border-0 px-2 py-0.5 font-semibold", MOMENTUM_FILL[safe], MOMENTUM_TEXT[safe])}
			title={method || "Observed changes only; not a prediction"}
		>
			<Icon role="img" aria-label={`Opportunity momentum: ${MOMENTUM_NAMES[safe]}`} />
			{MOMENTUM_NAMES[safe]}
		</Badge>
	);
}

/** Opportunity momentum as coloured text with its icon (table cells). */
export function TrendLabel({ level, method }: { level: unknown; method?: string }) {
	const safe = safeMomentum(level);
	const Icon = MOMENTUM_ICONS[safe];
	return (
		<span
			className={cn("inline-flex items-center gap-1.5 font-semibold", MOMENTUM_TEXT[safe])}
			title={method || "Observed changes only; not a prediction"}
		>
			<Icon role="img" aria-label={`Opportunity momentum: ${MOMENTUM_NAMES[safe]}`} className="size-4 shrink-0" />
			{MOMENTUM_NAMES[safe]}
		</span>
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
			className="flex flex-wrap gap-x-3 text-xs text-muted-foreground tabular-nums"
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
	strong: Check,
	mixed: ArrowLeftRight,
	watch: CircleDot,
	neutral: Minus,
	unavailable: CircleDashed,
} as const;

const INTEREST_STYLES = {
	strong: "bg-positive text-positive-foreground",
	mixed: "bg-caution text-caution-foreground",
	watch: "bg-info text-info-foreground",
	neutral: "bg-secondary text-soft-foreground",
	unavailable: "bg-secondary text-muted-foreground",
} as const;

/** Review interest (the stored label) as the game's signal tag. */
export function InterestBadge({ interest, className }: { interest: Interest | null | undefined; className?: string }) {
	const level = safeInterest(interest?.level);
	const label = interest?.label || "Data incomplete";
	const Icon = INTEREST_ICONS[level];
	return (
		<Badge
			variant="outline"
			className={cn("border-0 px-2.5 py-1 font-semibold [&>svg]:size-3.5", INTEREST_STYLES[level], className)}
		>
			<Icon role="img" aria-label={`Review interest: ${level}`} strokeWidth={2.5} />
			{label}
		</Badge>
	);
}

const MARK_SIZES = { sm: "size-9 text-[11px]", md: "size-11 text-xs", lg: "size-14 text-sm" } as const;

/** Official team logo in a round chip; the team code when no logo was collected. */
export function TeamMark({
	code,
	src,
	size = "sm",
	className,
}: {
	code: string;
	src: string | null | undefined;
	size?: keyof typeof MARK_SIZES;
	className?: string;
}) {
	return (
		<span
			className={cn(
				"inline-flex shrink-0 items-center justify-center rounded-full bg-secondary font-bold",
				MARK_SIZES[size],
				className,
			)}
		>
			{src ? <img src={src} alt={`${code} team logo`} className="size-[78%] object-contain" /> : code}
		</span>
	);
}

const FORM_STYLES: Record<FormGame["result"], string> = {
	W: "bg-positive text-positive-foreground",
	L: "bg-negative text-negative-foreground",
	OTL: "bg-caution text-caution-foreground",
};

/** Verified form results as square tokens, oldest to newest. */
export function FormTokens({
	items,
	className,
	size = "sm",
}: {
	items: FormGame[];
	className?: string;
	size?: "sm" | "md";
}) {
	return (
		<div className={cn("flex flex-wrap gap-[3px]", className)}>
			{items.map((game) => {
				const detail = `${game.date} vs ${game.opponent} · ${game.score} (${game.finish})`;
				return (
					<span
						key={game.game_id}
						data-form-token={game.result}
						title={detail}
						role="img"
						aria-label={`${game.result === "OTL" ? "Overtime loss" : game.result === "W" ? "Win" : "Loss"}: ${detail}`}
						className={cn(
							"inline-flex items-center justify-center text-[10px] font-bold",
							size === "sm" ? "size-5" : "size-[22px]",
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

/** The last `count` verified games, or null when fewer than 10 are verified (incomplete form is never drawn). */
export function verifiedForm(items: FormGame[] | null | undefined, count: 5 | 10): FormGame[] | null {
	return items && items.length >= 10 ? items.slice(-count) : null;
}

/** Labelled form line: "CBJ L5 · 3-2-0" then tokens, or an explicit incomplete state. */
export function FormStrip({
	items,
	code,
	count,
}: {
	items: FormGame[] | null | undefined;
	code: string;
	count: 5 | 10;
}) {
	const subset = verifiedForm(items, count);
	return (
		<div className="my-1 flex flex-wrap items-center gap-2 text-xs">
			<span className="min-w-20 whitespace-nowrap text-muted-foreground">
				{code} L{count}
				{subset ? ` · ${formRecord(subset)}` : ""}
			</span>
			{subset ? <FormTokens items={subset} /> : <span className="text-muted-foreground">Unverified or incomplete</span>}
		</div>
	);
}

/** L10 hit ticks (decorative) followed by the hit count. */
export function HitTicks({ hits, games }: { hits: number; games: number }) {
	return (
		<div className="flex items-center gap-2.5">
			<span aria-hidden="true" className="inline-flex gap-0.5">
				{Array.from({ length: games }, (_, index) => (
					// biome-ignore lint/suspicious/noArrayIndexKey: fixed-length decorative ticks
					<span key={index} className={cn("inline-block h-3.5 w-[5px]", index < hits ? "bg-brand" : "bg-accent")} />
				))}
			</span>
			<span className="font-semibold tabular-nums">
				{hits}/{games}
			</span>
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
				className="mt-1 h-1.5 overflow-hidden bg-muted"
				role="img"
				aria-label={`${ariaLabel}: ${value === null ? "unavailable" : value.toFixed(digits)}`}
			>
				<div
					className={cn("h-full", tone === "for" ? "bg-brand" : "bg-muted-foreground")}
					style={{ width: `${width}%` }}
				/>
			</div>
		</div>
	);
}

export function ExternalLink({ href, children }: { href: string; children: ReactNode }) {
	return (
		<a href={href} target="_blank" rel="noopener noreferrer" className="text-brand underline underline-offset-2">
			{children}
		</a>
	);
}
