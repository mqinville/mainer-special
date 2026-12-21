import { isIsoDay } from "@mainer/core/time";
import { useSuspenseQuery } from "@tanstack/react-query";
import { createFileRoute, Link, notFound, stripSearchParams } from "@tanstack/react-router";
import type { ReactNode } from "react";
import { SlateView } from "#/components/slate/slate-view";
import { SLATE_SEARCH_DEFAULTS, type SlateSearch, slateSearchSchema } from "#/lib/search";
import { slateQuery } from "#/server/research.functions";

export const Route = createFileRoute("/slate/$day")({
	validateSearch: slateSearchSchema,
	search: { middlewares: [stripSearchParams(SLATE_SEARCH_DEFAULTS)] },
	params: {
		parse: ({ day }) => {
			if (!isIsoDay(day)) throw notFound();
			return { day };
		},
	},
	loader: ({ context, params }) => context.queryClient.ensureQueryData(slateQuery(params.day)),
	head: ({ params }) => ({ meta: [{ title: `Mainer Special | Matchups ${params.day}` }] }),
	component: SlatePage,
});

function DayLink({ day, children }: { day: string; children: ReactNode }) {
	return (
		<Link to="/slate/$day" params={{ day }} className="text-sky-300 underline underline-offset-2">
			{children}
		</Link>
	);
}

function SlatePage() {
	const { day } = Route.useParams();
	const search = Route.useSearch();
	const navigate = Route.useNavigate();
	const { data } = useSuspenseQuery(slateQuery(day));
	return (
		<SlateView
			data={data}
			search={search}
			onSearch={(patch: Partial<SlateSearch>, options) =>
				navigate({
					search: (previous) => ({ ...previous, ...patch }),
					replace: options?.replace,
					hash: options?.hash,
					resetScroll: false,
				})
			}
			onDay={(next) => navigate({ to: "/slate/$day", params: { day: next }, search: {} })}
			DayLink={DayLink}
		/>
	);
}
