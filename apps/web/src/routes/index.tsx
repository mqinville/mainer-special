import { createFileRoute, redirect } from "@tanstack/react-router";
import { getTodaySlateDay } from "#/server/research.functions";

/** `/` → today's America/Toronto slate, computed on the server at request time. */
export const Route = createFileRoute("/")({
	beforeLoad: async () => {
		const day = await getTodaySlateDay();
		throw redirect({ to: "/slate/$day", params: { day } });
	},
});
