import { isIsoDay } from "@mainer/core/time";
import { notFound } from "@tanstack/react-router";

/** Route `params` for `$day` segments: anything but a real ISO date is a 404. */
export const dayParams = {
	parse: ({ day }: { day: string }) => {
		if (!isIsoDay(day)) throw notFound();
		return { day };
	},
};
