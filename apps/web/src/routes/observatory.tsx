import { useSuspenseQuery } from "@tanstack/react-query";
import { createFileRoute, stripSearchParams } from "@tanstack/react-router";
import { ObservatoryView } from "#/components/observatory/observatory-view";
import { OBSERVATORY_SEARCH_DEFAULTS, type ObservatorySearch, observatorySearchSchema } from "#/lib/search";
import { observatoryQuery } from "#/server/research.functions";

export const Route = createFileRoute("/observatory")({
	validateSearch: observatorySearchSchema,
	search: { middlewares: [stripSearchParams(OBSERVATORY_SEARCH_DEFAULTS)] },
	loader: ({ context }) => context.queryClient.ensureQueryData(observatoryQuery()),
	head: () => ({ meta: [{ title: "Mainer Special | Data Observatory" }] }),
	component: ObservatoryPage,
});

function ObservatoryPage() {
	const search = Route.useSearch();
	const navigate = Route.useNavigate();
	const { data } = useSuspenseQuery(observatoryQuery());
	return (
		<ObservatoryView
			data={data}
			search={search}
			onSearch={(patch: Partial<ObservatorySearch>, options) =>
				navigate({ search: (previous) => ({ ...previous, ...patch }), replace: options?.replace, resetScroll: false })
			}
		/>
	);
}
