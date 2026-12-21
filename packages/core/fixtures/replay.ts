/**
 * Offline replay of the frozen recorded fixtures (`2026-12-13/`, `2026-11-20/`;
 * recorded before cutover by the since-removed Python recorder). Used by golden
 * parity tests and by the ingest CLIs' `--replay <dir>` offline mode.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { SourceFetchError } from "../src/errors.ts";
import type { Fetcher, PipelineContext } from "../src/fetcher.ts";

interface ManifestEntry {
	status: number;
	file: string;
	bytes: number;
	trimmed?: string;
	error?: string;
}

export interface FixtureManifest {
	day: string;
	recorded_at_utc: string;
	no_game?: boolean;
	responses: Record<string, ManifestEntry>;
}

export const FIXTURES_ROOT = import.meta.dir;

export function fixtureDir(day: string): string {
	return join(FIXTURES_ROOT, day);
}

export function loadManifest(dir: string): FixtureManifest {
	return JSON.parse(readFileSync(join(dir, "manifest.json"), "utf8")) as FixtureManifest;
}

/** A Fetcher serving recorded bytes; unrecorded URLs fail like a network error. */
export function replayFetcher(dir: string, misses: string[] = []): Fetcher {
	const manifest = loadManifest(dir);
	return async (url) => {
		const entry = manifest.responses[url];
		if (!entry) {
			misses.push(url);
			throw new SourceFetchError(`fixture not recorded: ${url}`, url);
		}
		if (entry.error) throw new SourceFetchError(entry.error, url);
		const body = Bun.gunzipSync(readFileSync(join(dir, entry.file)));
		if (entry.status >= 400)
			throw new SourceFetchError(`HTTP Error ${entry.status}: recorded error`, url, entry.status);
		return body;
	};
}

/** Pipeline context frozen at the recording instant, with no politeness delays. */
export function replayContext(dir: string, misses: string[] = []): PipelineContext {
	const manifest = loadManifest(dir);
	const frozen = new Date(manifest.recorded_at_utc);
	return {
		fetch: replayFetcher(dir, misses),
		sleep: async () => {},
		now: () => new Date(frozen.getTime()),
	};
}

/** Read a gzip-compressed golden: the legacy Python pipeline's output over the recorded bytes (frozen baseline). */
export function loadExpected<T = unknown>(dir: string, name: string): T {
	return JSON.parse(
		new TextDecoder().decode(Bun.gunzipSync(readFileSync(join(dir, "expected", `${name}.json.gz`)))),
	) as T;
}

/** Read a JSON input copied from the legacy data/ at record time (archives, coaching library). */
export function loadInput<T = unknown>(dir: string, relative: string): T {
	return JSON.parse(readFileSync(join(dir, "inputs", relative), "utf8")) as T;
}
