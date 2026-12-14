/**
 * The real network `Fetcher` and its provenance recorder.
 *
 * Politeness matches the legacy `src.collect.fetch`: identifying User-Agent,
 * 35 s timeout, 14 MB body cap, and retries ONLY on HTTP 429 (Retry-After
 * clamped to 1..60 s, else 5/15/35 s). Every attempt is recorded as a
 * provenance row; successful bodies are kept in memory per run so normalized
 * persistence never refetches.
 */
import { STATUS_CODES } from "node:http";
import { SourceFetchError } from "@mainer/core/errors";
import type { Fetcher, SourceAnnotation, SourceKind } from "@mainer/core/fetcher";
import { pyFloat, pyG } from "@mainer/core/py";

export const USER_AGENT = "MainerSpecial/1.0 (personal NHL research)";
export const ACCEPT = "application/json,text/csv,*/*";
export const TIMEOUT_MS = 35_000;
export const MAX_BYTES = 14_000_000;
export const RETRY_SCHEDULE_S = [5, 15, 35] as const;
export const MAX_RETRIES = 3;
/** Kinds re-fetched on every call (in-flight requests are still shared): the hobby run refreshes game states. */
export const UNCACHED_KINDS: Partial<Record<SourceKind, true>> = { nhl_score: true };

export type FetchStatus = "ok" | "http_error" | "network_error" | "invalid";

/** One attempt outcome; maps 1:1 onto a `source_fetches` row. */
export interface FetchRecord {
	url: string;
	sourceKind: SourceKind;
	retrievedAt: string;
	httpStatus: number | null;
	status: FetchStatus;
	sha256: string | null;
	bytes: number | null;
	releaseDate: string | null;
	latestGameDate: string | null;
	error: string | null;
}

export function sha256Hex(body: Uint8Array): string {
	return new Bun.CryptoHasher("sha256").update(body).digest("hex");
}

/** Per-run provenance log plus captured response bodies by kind. */
export class FetchRecorder {
	readonly records: FetchRecord[] = [];
	private readonly bodies = new Map<SourceKind, Map<string, Uint8Array>>();
	private flushed = 0;

	add(record: FetchRecord): void {
		this.records.push(record);
	}

	success(url: string, kind: SourceKind, retrievedAt: Date, httpStatus: number | null, body: Uint8Array): void {
		this.add({
			url,
			sourceKind: kind,
			retrievedAt: retrievedAt.toISOString(),
			httpStatus,
			status: "ok",
			sha256: sha256Hex(body),
			bytes: body.byteLength,
			releaseDate: null,
			latestGameDate: null,
			error: null,
		});
		let byUrl = this.bodies.get(kind);
		if (!byUrl) {
			byUrl = new Map();
			this.bodies.set(kind, byUrl);
		}
		byUrl.set(url, body);
	}

	failure(
		url: string,
		kind: SourceKind,
		retrievedAt: Date,
		status: FetchStatus,
		httpStatus: number | null,
		error: string,
	): void {
		this.add({
			url,
			sourceKind: kind,
			retrievedAt: retrievedAt.toISOString(),
			httpStatus,
			status,
			sha256: null,
			bytes: null,
			releaseDate: null,
			latestGameDate: null,
			error: error.slice(0, 500),
		});
	}

	/** `ctx.annotate`: attach parse-time facts to the latest record for the URL. */
	annotate(url: string, note: SourceAnnotation): void {
		for (let i = this.records.length - 1; i >= 0; i--) {
			const record = this.records[i];
			if (record.url !== url) continue;
			if (note.releaseDate !== undefined) record.releaseDate = note.releaseDate;
			if (note.latestGameDate !== undefined) record.latestGameDate = note.latestGameDate;
			if (note.invalid) {
				record.status = "invalid";
				record.error = note.invalid.slice(0, 500);
			}
			return;
		}
	}

	/** Latest captured successful body per URL for a kind. */
	bodiesOf(kind: SourceKind): Array<{ url: string; body: Uint8Array }> {
		return [...(this.bodies.get(kind) ?? new Map<string, Uint8Array>())].map(([url, body]) => ({ url, body }));
	}

	body(url: string, kind: SourceKind): Uint8Array | null {
		return this.bodies.get(kind)?.get(url) ?? null;
	}

	/** Records added since the previous drain (for writing to `source_fetches`). */
	drain(): FetchRecord[] {
		const out = this.records.slice(this.flushed);
		this.flushed = this.records.length;
		return out;
	}
}

export type FetchImpl = (url: string, init: RequestInit) => Promise<Response>;

export interface HttpFetcherOptions {
	recorder: FetchRecorder;
	githubToken?: string | null;
	fetchImpl?: FetchImpl;
	sleep?: (ms: number) => Promise<void>;
	now?: () => Date;
	/** Rate-limit notices (legacy printed them to stderr). */
	warn?: (line: string) => void;
	timeoutMs?: number;
	maxBytes?: number;
}

function requestHeaders(url: string, githubToken: string | null | undefined): Record<string, string> {
	const headers: Record<string, string> = { "User-Agent": USER_AGENT, Accept: ACCEPT };
	if (githubToken && new URL(url).hostname === "api.github.com") headers.Authorization = `Bearer ${githubToken}`;
	return headers;
}

/** Legacy delay rule: `min(60, max(1, float(Retry-After)))`, else the fixed schedule. */
export function retryDelaySeconds(retryAfter: string | null, attempt: number): number {
	if (retryAfter) {
		try {
			const value = pyFloat(retryAfter);
			// Python's max(1, nan) keeps 1.
			return Number.isNaN(value) ? 1 : Math.min(60, Math.max(1, value));
		} catch {
			// Not numeric (e.g. an HTTP date): fall through to the schedule.
		}
	}
	return RETRY_SCHEDULE_S[attempt];
}

class BodyTooLarge extends Error {}

async function readCapped(response: Response, maxBytes: number): Promise<Uint8Array> {
	if (!response.body) return new Uint8Array(0);
	const reader = response.body.getReader();
	const chunks: Uint8Array[] = [];
	let total = 0;
	for (;;) {
		const { done, value } = await reader.read();
		if (done) break;
		total += value.byteLength;
		if (total >= maxBytes) {
			await reader.cancel().catch(() => {});
			throw new BodyTooLarge();
		}
		chunks.push(value);
	}
	const out = new Uint8Array(total);
	let offset = 0;
	for (const chunk of chunks) {
		out.set(chunk, offset);
		offset += chunk.byteLength;
	}
	return out;
}

function networkMessage(error: unknown): string {
	if (error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError")) return "timed out";
	const text = error instanceof Error ? error.message : String(error);
	return `<urlopen error ${text}>`;
}

/** Uncached network fetcher; one provenance record per attempt. */
export function httpFetcher(options: HttpFetcherOptions): Fetcher {
	const {
		recorder,
		githubToken,
		fetchImpl = (url, init) => fetch(url, init),
		sleep = (ms) => Bun.sleep(ms),
		now = () => new Date(),
		warn = (line) => console.error(line),
		timeoutMs = TIMEOUT_MS,
		maxBytes = MAX_BYTES,
	} = options;
	return async (url, kind) => {
		const headers = requestHeaders(url, githubToken);
		for (let attempt = 0; attempt <= MAX_RETRIES; attempt++) {
			const startedAt = now();
			let response: Response;
			try {
				response = await fetchImpl(url, { headers, signal: AbortSignal.timeout(timeoutMs), redirect: "follow" });
			} catch (error) {
				const message = networkMessage(error);
				recorder.failure(url, kind, startedAt, "network_error", null, message);
				throw new SourceFetchError(message, url);
			}
			if (response.status >= 400) {
				const reason = response.statusText || STATUS_CODES[response.status] || "";
				const message = `HTTP Error ${response.status}: ${reason}`;
				recorder.failure(url, kind, startedAt, "http_error", response.status, message);
				await response.body?.cancel().catch(() => {});
				if (response.status !== 429 || attempt === MAX_RETRIES) {
					throw new SourceFetchError(message, url, response.status);
				}
				const delay = retryDelaySeconds(response.headers.get("Retry-After"), attempt);
				warn(`Rate-limited by source: retrying after ${pyG(delay)}s (${attempt + 1}/${MAX_RETRIES})`);
				await sleep(delay * 1000);
				continue;
			}
			let body: Uint8Array;
			try {
				body = await readCapped(response, maxBytes);
			} catch (error) {
				if (error instanceof BodyTooLarge) {
					const message = "Source exceeds 14 MB safety limit";
					recorder.failure(url, kind, startedAt, "invalid", response.status, message);
					throw new SourceFetchError(message, url);
				}
				const message = networkMessage(error);
				recorder.failure(url, kind, startedAt, "network_error", response.status, message);
				throw new SourceFetchError(message, url);
			}
			recorder.success(url, kind, startedAt, response.status, body);
			return body;
		}
		throw new SourceFetchError("Unexpected download retry exhaustion", url);
	};
}

/** Wraps a non-recording fetcher (fixture replay) so each call leaves one provenance record. */
export function recordingFetcher(inner: Fetcher, recorder: FetchRecorder, now: () => Date): Fetcher {
	return async (url, kind) => {
		const startedAt = now();
		try {
			const body = await inner(url, kind);
			recorder.success(url, kind, startedAt, 200, body);
			return body;
		} catch (error) {
			const status = error instanceof SourceFetchError ? error.status : null;
			const message = error instanceof Error ? error.message : String(error);
			recorder.failure(url, kind, startedAt, status === null ? "network_error" : "http_error", status, message);
			throw error;
		}
	};
}

/**
 * Per-run URL cache: concurrent same-URL requests share one download and
 * completed bodies are reused (legacy full-slate lru_cache). Failures are not
 * cached; `uncachedKinds` are only de-duplicated while in flight.
 */
export function cachingFetcher(
	inner: Fetcher,
	uncachedKinds: Partial<Record<SourceKind, true>> = UNCACHED_KINDS,
): Fetcher {
	const cache = new Map<string, Promise<Uint8Array>>();
	return (url, kind) => {
		const hit = cache.get(url);
		if (hit) return hit;
		const pending = inner(url, kind);
		cache.set(url, pending);
		pending.then(
			() => {
				if (uncachedKinds[kind]) cache.delete(url);
			},
			() => cache.delete(url),
		);
		return pending;
	};
}
