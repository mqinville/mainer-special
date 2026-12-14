/**
 * Environment validation and PipelineContext construction for the ingest CLIs:
 * the real network context, or an offline fixture replay (`--replay <dir>`).
 */
import type { PipelineContext } from "@mainer/core/fetcher";
import { loadManifest, replayFetcher } from "@mainer/core/fixtures/replay";
import { z } from "zod";
import { cachingFetcher, FetchRecorder, httpFetcher, recordingFetcher } from "./http.ts";

/** Empty strings (unset GitHub Actions secrets) count as absent. */
const optionalSecret = z.preprocess((v) => (v === "" ? undefined : v), z.string().min(1).optional());

export const IngestEnvSchema = z.object({
	DATABASE_URL: z
		.string({ error: "DATABASE_URL is required" })
		.url("DATABASE_URL must be a URL")
		.startsWith("postgres", "DATABASE_URL must be a postgres:// URL"),
	GITHUB_TOKEN: optionalSecret,
});
export type IngestEnv = z.infer<typeof IngestEnvSchema>;

/** Validates env without ever echoing values (Zod issues carry paths/messages only). */
export function loadEnv(source: Record<string, string | undefined> = process.env): IngestEnv {
	const parsed = IngestEnvSchema.safeParse(source);
	if (!parsed.success) {
		const detail = parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ");
		throw new Error(`Invalid environment: ${detail}`);
	}
	return parsed.data;
}

export interface IngestContext {
	ctx: PipelineContext;
	recorder: FetchRecorder;
	offline: boolean;
	replayDir: string | null;
	/** Replay only: URLs the pipeline requested that the fixture did not record. */
	misses: string[];
}

const stderrLog = (line: string) => console.error(line);

export function liveContext(
	options: { githubToken?: string | null; log?: (line: string) => void } = {},
): IngestContext {
	const log = options.log ?? stderrLog;
	const recorder = new FetchRecorder();
	const now = () => new Date();
	const fetcher = cachingFetcher(httpFetcher({ recorder, githubToken: options.githubToken, now, warn: log }));
	return {
		ctx: {
			fetch: fetcher,
			sleep: (ms) => Bun.sleep(ms),
			now,
			log,
			annotate: (url, note) => recorder.annotate(url, note),
		},
		recorder,
		offline: false,
		replayDir: null,
		misses: [],
	};
}

/** Offline replay: recorded bytes, frozen `now` at the recording instant, no politeness delays. */
export function replayIngestContext(dir: string, options: { log?: (line: string) => void } = {}): IngestContext {
	const log = options.log ?? stderrLog;
	const recorder = new FetchRecorder();
	const misses: string[] = [];
	const frozen = new Date(loadManifest(dir).recorded_at_utc);
	const now = () => new Date(frozen.getTime());
	const fetcher = cachingFetcher(recordingFetcher(replayFetcher(dir, misses), recorder, now));
	return {
		ctx: {
			fetch: fetcher,
			sleep: async () => {},
			now,
			log,
			annotate: (url, note) => recorder.annotate(url, note),
		},
		recorder,
		offline: true,
		replayDir: dir,
		misses,
	};
}
