import { createFileRoute, redirect } from "@tanstack/react-router";
import { getTodaySlateDay } from "#/server/research.functions";

/** `/track-record` → the screening audit through today's America/Toronto date. */
export const Route = createFileRoute("/track-record/")({
	beforeLoad: async () => {
		const day = await getTodaySlateDay();
		throw redirect({ to: "/track-record/$day", params: { day } });
	},
});
