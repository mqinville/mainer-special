/**
 * The I/O contract between pure pipelines (packages/core) and the outside world.
 * Core never performs I/O itself; it calls the injected `fetch`, which the ingest
 * package implements with politeness/retries/provenance, and tests implement by
 * replaying recorded fixtures.
 */
import type { z } from "zod";
import { SourceFetchError } from "./errors.ts";

export const SOURCE_KINDS = [
	"github_contents",
	"fanduel_skaters_csv",
	"fanduel_goalies_csv",
	"moneypuck_team_csv",
	"moneypuck_skater_csv",
	"nhl_score",
	"nhl_club_schedule",
	"nhl_boxscore",
	"nhl_roster",
	"nhl_logo",
	"daily_hockey_game",
	"daily_hockey_team_lines",
] as const;
export type SourceKind = (typeof SOURCE_KINDS)[number];

/** Provenance facts a pipeline learns about a response after parsing it. */
export interface SourceAnnotation {
	releaseDate?: string | null;
	latestGameDate?: string | null;
	/** Parsed but rejected (schema/integrity), distinct from a transport failure. */
	invalid?: string | null;
}

/**
 * Download raw bytes. Must throw `SourceFetchError` for HTTP errors (status set),
 * network failures and the 14 MB cap. Same-URL requests within one run may be
 * served from a cache (the legacy pipeline used lru_cache for full-slate runs).
 */
export type Fetcher = (url: string, kind: SourceKind) => Promise<Uint8Array>;

export interface PipelineContext {
	fetch: Fetcher;
	/** Politeness pause; replay implementations resolve immediately. */
	sleep: (ms: number) => Promise<void>;
	/** Wall clock. Frozen in replay so goldens are deterministic. */
	now: () => Date;
	/** One-line progress/diagnostic output (CLIs print; tests may collect). */
	log?: (line: string) => void;
	/** Attach provenance learned after parsing (release date, latest game date, rejection). */
	annotate?: (url: string, note: SourceAnnotation) => void;
}

const decoder = new TextDecoder("utf-8", { fatal: true });

export function decodeText(body: Uint8Array, url: string): string {
	try {
		return decoder.decode(body);
	} catch {
		throw new SourceFetchError(`Response is not valid UTF-8: ${url}`, url);
	}
}

export async function fetchText(ctx: PipelineContext, url: string, kind: SourceKind): Promise<string> {
	return decodeText(await ctx.fetch(url, kind), url);
}

/** Fetch, JSON-decode and Zod-validate. Validation failures are annotated and rethrown. */
export async function fetchJson<T extends z.ZodType>(
	ctx: PipelineContext,
	url: string,
	kind: SourceKind,
	schema: T,
): Promise<z.infer<T>> {
	const text = await fetchText(ctx, url, kind);
	const parsed = schema.safeParse(JSON.parse(text));
	if (!parsed.success) {
		const reason = `Source payload failed validation: ${parsed.error.issues
			.slice(0, 3)
			.map((i) => `${i.path.join(".")}: ${i.message}`)
			.join("; ")}`;
		ctx.annotate?.(url, { invalid: reason });
		throw new SourceFetchError(reason, url);
	}
	return parsed.data;
}

/** Bounded-concurrency map preserving input order (stand-in for ThreadPoolExecutor). */
export async function mapPool<T, R>(items: readonly T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
	const out = new Array<R>(items.length);
	let next = 0;
	const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
		while (next < items.length) {
			const index = next++;
			out[index] = await fn(items[index]);
		}
	});
	await Promise.all(workers);
	return out;
}
