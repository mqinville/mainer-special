import type { ComponentType, ReactNode } from "react";

export interface DayLinkProps {
	day: string;
	children: ReactNode;
	className?: string;
	"aria-current"?: "date";
	"aria-label"?: string;
}

/** Day-scoped pages: `/slate/<day>`, `/leads/<day>`, `/track-record/<day>`. */
export type DayPage = "slate" | "leads" | "track-record";

/** A link to the current page for another day; the route passes a router `Link`, tests and static renders use an anchor. */
export type DayLinkComponent = ComponentType<DayLinkProps>;

/** Router-free fallback so a view renders standalone (tests, static render). */
export function anchorDayLink(page: DayPage): DayLinkComponent {
	return function AnchorDayLink({ day, children, ...props }: DayLinkProps) {
		return (
			<a href={`/${page}/${day}`} {...props}>
				{children}
			</a>
		);
	};
}
