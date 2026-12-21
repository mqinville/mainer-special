import { useSuspenseQuery } from "@tanstack/react-query";
import { createFileRoute, Link, stripSearchParams } from "@tanstack/react-router";
import type { DayLinkProps } from "#/components/slate/day-link";
import { LeadsView } from "#/components/slate/leads-view";
import { dayParams } from "#/lib/day-route";
import { LEADS_SEARCH_DEFAULTS, type LeadsSearch, leadsSearchSchema } from "#/lib/search";
import { slateQuery } from "#/server/research.functions";

export const Route = createFileRoute("/leads/$day")({
	validateSearch: leadsSearchSchema,
	search: { middlewares: [stripSearchParams(LEADS_SEARCH_DEFAULTS)] },
	params: dayParams,
	loader: ({ context, params }) => context.queryClient.ensureQueryData(slateQuery(params.day)),
	head: ({ params }) => ({ meta: [{ title: `Mainer Special | Player leads ${params.day}` }] }),
	component: LeadsPage,
});

function DayLink({ day, children, ...props }: DayLinkProps) {
	return (
		<Link to="/leads/$day" params={{ day }} {...props}>
			{children}
		</Link>
	);
}

function LeadsPage() {
	const { day } = Route.useParams();
	const search = Route.useSearch();
	const navigate = Route.useNavigate();
	const { data } = useSuspenseQuery(slateQuery(day));
	return (
		<LeadsView
			data={data}
			search={search}
			onSearch={(patch: Partial<LeadsSearch>) =>
				navigate({ search: (previous) => ({ ...previous, ...patch }), resetScroll: false })
			}
			onInspect={(gameId, market) =>
				navigate({
					to: "/slate/$day",
					params: { day },
					search: { game: Number(gameId), market, tab: "players" },
					hash: "section-player-intelligence",
				})
			}
			onDay={(next) => navigate({ to: "/leads/$day", params: { day: next }, search: {} })}
			DayLink={DayLink}
		/>
	);
}
