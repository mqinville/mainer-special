import { assertIsoDay, slateDay } from "@mainer/core/time";
import { queryOptions } from "@tanstack/react-query";
import { createServerFn } from "@tanstack/react-start";
import { loadObservatory, loadSlatePage } from "./research.server";

/**
 * Outputs are Zod-validated documents read from JSONB, so they are JSON by construction.
 * The loose (passthrough) schemas carry `[key: string]: unknown` index signatures that the
 * compile-time serializability check cannot prove, hence `output: false`.
 */
const OUTPUT_FROM_JSONB = { output: false } as const;

/** Research for one Eastern slate date. Read-only, no auth (public research data). */
export const getSlatePage = createServerFn({ method: "GET", strict: OUTPUT_FROM_JSONB })
	.validator((day: unknown) => assertIsoDay(day))
	.handler(({ data }) => loadSlatePage(data));

export const getObservatory = createServerFn({ method: "GET", strict: OUTPUT_FROM_JSONB }).handler(() =>
	loadObservatory(),
);

/** Today's America/Toronto slate date, evaluated on the server at request time. */
export const getTodaySlateDay = createServerFn({ method: "GET" }).handler(() => slateDay(new Date()));

export const slateQuery = (day: string) =>
	queryOptions({ queryKey: ["slate", day], queryFn: () => getSlatePage({ data: day }) });

export const observatoryQuery = () => queryOptions({ queryKey: ["observatory"], queryFn: () => getObservatory() });
