import type { ComponentType, ReactNode } from "react";

export interface DayLinkProps {
	day: string;
	children: ReactNode;
	className?: string;
	"aria-current"?: "date";
	"aria-label"?: string;
}

/** A link to `/slate/<day>`; the route passes a router `Link`, tests and static renders use an anchor. */
export type DayLinkComponent = ComponentType<DayLinkProps>;

/** Router-free fallback so the view renders standalone (tests, static render). */
export function AnchorDayLink({ day, children, ...props }: DayLinkProps) {
	return (
		<a href={`/slate/${day}`} {...props}>
			{children}
		</a>
	);
}
