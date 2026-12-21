import { useSuspenseQuery } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import type { DayLinkProps } from "#/components/slate/day-link";
import { TrackRecordView } from "#/components/slate/track-record-view";
import { dayParams } from "#/lib/day-route";
import { slateQuery } from "#/server/research.functions";

export const Route = createFileRoute("/track-record/$day")({
	params: dayParams,
	loader: ({ context, params }) => context.queryClient.ensureQueryData(slateQuery(params.day)),
	head: ({ params }) => ({ meta: [{ title: `Mainer Special | Track record ${params.day}` }] }),
	component: TrackRecordPage,
});

function DayLink({ day, children, ...props }: DayLinkProps) {
	return (
		<Link to="/track-record/$day" params={{ day }} {...props}>
			{children}
		</Link>
	);
}

function TrackRecordPage() {
	const { day } = Route.useParams();
	const navigate = Route.useNavigate();
	const { data } = useSuspenseQuery(slateQuery(day));
	return (
		<TrackRecordView
			data={data}
			onDay={(next) => navigate({ to: "/track-record/$day", params: { day: next } })}
			DayLink={DayLink}
		/>
	);
}
