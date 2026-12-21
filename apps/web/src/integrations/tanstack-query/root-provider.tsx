import { QueryClient } from "@tanstack/react-query";

export function getContext() {
	const queryClient = new QueryClient({
		defaultOptions: {
			// Research documents change only when an ingest run lands; refresh when the reader returns.
			queries: { staleTime: 30_000, refetchOnWindowFocus: true },
		},
	});
	return { queryClient };
}
