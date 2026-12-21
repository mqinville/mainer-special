import { createFileRoute, redirect } from "@tanstack/react-router";
import { getTodaySlateDay } from "#/server/research.functions";

/** `/leads` → today's America/Toronto player leads, computed on the server at request time. */
export const Route = createFileRoute("/leads/")({
	beforeLoad: async () => {
		const day = await getTodaySlateDay();
		throw redirect({ to: "/leads/$day", params: { day } });
	},
});
