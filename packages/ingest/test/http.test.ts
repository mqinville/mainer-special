import { describe, expect, test } from "bun:test";
import { SourceFetchError } from "@mainer/core/errors";
import { loadEnv } from "../src/context.ts";
import {
	cachingFetcher,
	type FetchImpl,
	FetchRecorder,
	httpFetcher,
	recordingFetcher,
	retryDelaySeconds,
	sha256Hex,
} from "../src/http.ts";

const encoder = new TextEncoder();
const NOW = new Date("2026-12-13T22:39:48Z");

interface Call {
	url: string;
	headers: Record<string, string>;
}

function fakeFetch(responses: Array<() => Response>): { impl: FetchImpl; calls: Call[] } {
	const calls: Call[] = [];
	let index = 0;
	const impl: FetchImpl = async (url, init) => {
		calls.push({ url, headers: { ...(init.headers as Record<string, string>) } });
		const next = responses[Math.min(index++, responses.length - 1)];
		return next();
	};
	return { impl, calls };
}

function setup(responses: Array<() => Response>, githubToken: string | null = null) {
	const recorder = new FetchRecorder();
	const { impl, calls } = fakeFetch(responses);
	const sleeps: number[] = [];
	const warnings: string[] = [];
	const fetcher = httpFetcher({
		recorder,
		githubToken,
		fetchImpl: impl,
		sleep: async (ms) => {
			sleeps.push(ms);
		},
		now: () => NOW,
		warn: (line) => warnings.push(line),
	});
	return { recorder, fetcher, calls, sleeps, warnings };
}

const rateLimited = (retryAfter?: string) => () =>
	new Response("slow down", {
		status: 429,
		statusText: "Too Many Requests",
		headers: retryAfter === undefined ? {} : { "Retry-After": retryAfter },
	});
const ok = (text: string) => () => new Response(text, { status: 200 });

describe("HttpFetcher", () => {
	test("sends the legacy politeness headers", async () => {
		const { fetcher, calls } = setup([ok("{}")]);
		await fetcher("https://api-web.nhle.com/v1/score/2026-12-13", "nhl_score");
		expect(calls[0].headers).toEqual({
			"User-Agent": "MainerSpecial/1.0 (personal NHL research)",
			Accept: "application/json,text/csv,*/*",
		});
	});

	test("retries 429 with the 5/15/35 s schedule and logs each wait", async () => {
		const { fetcher, calls, sleeps, warnings } = setup([rateLimited(), rateLimited(), rateLimited(), ok("done")]);
		const body = await fetcher("https://moneypuck.com/x.csv", "moneypuck_team_csv");
		expect(new TextDecoder().decode(body)).toBe("done");
		expect(calls.length).toBe(4);
		expect(sleeps).toEqual([5000, 15000, 35000]);
		expect(warnings).toEqual([
			"Rate-limited by source: retrying after 5s (1/3)",
			"Rate-limited by source: retrying after 15s (2/3)",
			"Rate-limited by source: retrying after 35s (3/3)",
		]);
	});

	test("honours Retry-After clamped to 1..60 seconds", async () => {
		const { fetcher, sleeps } = setup([rateLimited("120"), rateLimited("0.2"), rateLimited("2.5"), ok("done")]);
		await fetcher("https://moneypuck.com/x.csv", "moneypuck_team_csv");
		expect(sleeps).toEqual([60000, 1000, 2500]);
	});

	test("non-numeric Retry-After falls back to the schedule", () => {
		expect(retryDelaySeconds("Wed, 21 Oct 2026 07:28:00 GMT", 1)).toBe(15);
		expect(retryDelaySeconds("", 0)).toBe(5);
		expect(retryDelaySeconds("nan", 2)).toBe(1);
	});

	test("gives up after three retries with the HTTP status", async () => {
		const { fetcher, calls, recorder } = setup([rateLimited()]);
		const error = await fetcher("https://moneypuck.com/x.csv", "moneypuck_team_csv").catch((e) => e);
		expect(error).toBeInstanceOf(SourceFetchError);
		expect(error.status).toBe(429);
		expect(error.message).toBe("HTTP Error 429: Too Many Requests");
		expect(calls.length).toBe(4);
		expect(recorder.records.map((r) => [r.status, r.httpStatus])).toEqual([
			["http_error", 429],
			["http_error", 429],
			["http_error", 429],
			["http_error", 429],
		]);
	});

	test("does not retry other HTTP errors", async () => {
		const { fetcher, calls, sleeps } = setup([() => new Response("", { status: 404, statusText: "Not Found" })]);
		const error = await fetcher("https://api-web.nhle.com/v1/roster/BOS/current", "nhl_roster").catch((e) => e);
		expect(error).toBeInstanceOf(SourceFetchError);
		expect(error.status).toBe(404);
		expect(error.message).toBe("HTTP Error 404: Not Found");
		expect(calls.length).toBe(1);
		expect(sleeps).toEqual([]);
	});

	test("rejects bodies at the 14 MB safety limit", async () => {
		const recorder = new FetchRecorder();
		const fetcher = httpFetcher({
			recorder,
			fetchImpl: async () => new Response(new Uint8Array(64)),
			now: () => NOW,
			maxBytes: 64,
		});
		const error = await fetcher("https://moneypuck.com/big.csv", "moneypuck_skater_csv").catch((e) => e);
		expect(error).toBeInstanceOf(SourceFetchError);
		expect(error.message).toBe("Source exceeds 14 MB safety limit");
		expect(recorder.records[0].status).toBe("invalid");
		expect(recorder.bodiesOf("moneypuck_skater_csv")).toEqual([]);
	});

	test("accepts a body just under the limit", async () => {
		const recorder = new FetchRecorder();
		const fetcher = httpFetcher({
			recorder,
			fetchImpl: async () => new Response(new Uint8Array(63)),
			now: () => NOW,
			maxBytes: 64,
		});
		expect((await fetcher("https://moneypuck.com/ok.csv", "moneypuck_skater_csv")).byteLength).toBe(63);
	});

	test("sends GITHUB_TOKEN only to api.github.com", async () => {
		const { fetcher, calls } = setup([ok("[]")], "secret-token");
		await fetcher("https://api.github.com/repos/x/y/contents/NHL/csv", "github_contents");
		await fetcher("https://raw.githubusercontent.com/x/y/main/a.csv", "fanduel_skaters_csv");
		await fetcher("https://api.github.com.evil.example/repos", "github_contents");
		expect(calls[0].headers.Authorization).toBe("Bearer secret-token");
		expect(calls[1].headers.Authorization).toBeUndefined();
		expect(calls[2].headers.Authorization).toBeUndefined();
	});

	test("records network failures without a status", async () => {
		const recorder = new FetchRecorder();
		const fetcher = httpFetcher({
			recorder,
			fetchImpl: async () => {
				throw new TypeError("getaddrinfo ENOTFOUND");
			},
			now: () => NOW,
		});
		const error = await fetcher("https://daily.hockey/teams/x", "daily_hockey_team_lines").catch((e) => e);
		expect(error).toBeInstanceOf(SourceFetchError);
		expect(error.status).toBeNull();
		expect(recorder.records[0]).toMatchObject({ status: "network_error", httpStatus: null, sha256: null });
	});
});

describe("FetchRecorder", () => {
	test("records sha256, size and timestamp for successful responses", async () => {
		const { fetcher, recorder } = setup([ok("hello")]);
		await fetcher("https://api-web.nhle.com/v1/score/2026-12-13", "nhl_score");
		expect(recorder.records).toEqual([
			{
				url: "https://api-web.nhle.com/v1/score/2026-12-13",
				sourceKind: "nhl_score",
				retrievedAt: "2026-12-13T22:39:48.000Z",
				httpStatus: 200,
				status: "ok",
				sha256: "2cf24dba5fb0a30e26e83b2ac5b9e29e1b161e5c1fa7425e73043362938b9824",
				bytes: 5,
				releaseDate: null,
				latestGameDate: null,
				error: null,
			},
		]);
		expect(sha256Hex(encoder.encode("hello"))).toBe(recorder.records[0].sha256 as string);
	});

	test("annotations update the latest record for the URL and mark rejections invalid", () => {
		const recorder = new FetchRecorder();
		recorder.success("u", "moneypuck_team_csv", NOW, 200, encoder.encode("a"));
		recorder.success("u", "moneypuck_team_csv", NOW, 200, encoder.encode("b"));
		recorder.annotate("u", { latestGameDate: "2026-12-12", releaseDate: "2026-12-13" });
		recorder.annotate("u", { invalid: "Source payload failed validation: games: expected array" });
		expect(recorder.records[0]).toMatchObject({ status: "ok", latestGameDate: null });
		expect(recorder.records[1]).toMatchObject({
			status: "invalid",
			latestGameDate: "2026-12-12",
			releaseDate: "2026-12-13",
			error: "Source payload failed validation: games: expected array",
		});
	});

	test("drain returns only records added since the last drain", () => {
		const recorder = new FetchRecorder();
		recorder.success("a", "nhl_score", NOW, 200, encoder.encode("1"));
		expect(recorder.drain().map((r) => r.url)).toEqual(["a"]);
		recorder.failure("b", "nhl_roster", NOW, "http_error", 500, "HTTP Error 500: Internal Server Error");
		expect(recorder.drain().map((r) => r.url)).toEqual(["b"]);
		expect(recorder.drain()).toEqual([]);
	});

	test("captures bodies per kind for later persistence", () => {
		const recorder = new FetchRecorder();
		recorder.success("box1", "nhl_boxscore", NOW, 200, encoder.encode("x"));
		recorder.success("sched", "nhl_club_schedule", NOW, 200, encoder.encode("y"));
		expect(recorder.bodiesOf("nhl_boxscore").map((b) => b.url)).toEqual(["box1"]);
		expect(recorder.body("sched", "nhl_club_schedule")).toEqual(encoder.encode("y"));
	});

	test("replay recording maps recorded HTTP errors to http_error", async () => {
		const recorder = new FetchRecorder();
		const fetcher = recordingFetcher(
			async (url) => {
				throw new SourceFetchError("HTTP Error 404: recorded error", url, 404);
			},
			recorder,
			() => NOW,
		);
		await fetcher("https://x", "nhl_roster").catch(() => {});
		expect(recorder.records[0]).toMatchObject({ status: "http_error", httpStatus: 404 });
	});
});

describe("CachingFetcher", () => {
	test("de-duplicates concurrent requests and reuses completed bodies", async () => {
		let calls = 0;
		const gate = Promise.withResolvers<void>();
		const fetcher = cachingFetcher(async () => {
			calls++;
			await gate.promise;
			return encoder.encode("body");
		});
		const url = "https://api-web.nhle.com/v1/gamecenter/1/boxscore";
		const pending = Promise.all([fetcher(url, "nhl_boxscore"), fetcher(url, "nhl_boxscore")]);
		gate.resolve();
		const [a, b] = await pending;
		await fetcher(url, "nhl_boxscore");
		expect(calls).toBe(1);
		expect(a).toBe(b);
	});

	test("does not cache failures", async () => {
		let calls = 0;
		const fetcher = cachingFetcher(async (url) => {
			calls++;
			if (calls === 1) throw new SourceFetchError("timed out", url);
			return encoder.encode("ok");
		});
		await fetcher("u", "nhl_roster").catch(() => {});
		expect(new TextDecoder().decode(await fetcher("u", "nhl_roster"))).toBe("ok");
		expect(calls).toBe(2);
	});

	test("refetches the scoreboard so later reads see refreshed game states", async () => {
		let calls = 0;
		const fetcher = cachingFetcher(async () => encoder.encode(String(++calls)));
		await fetcher("https://api-web.nhle.com/v1/score/2026-12-13", "nhl_score");
		await fetcher("https://api-web.nhle.com/v1/score/2026-12-13", "nhl_score");
		expect(calls).toBe(2);
	});
});

describe("IngestEnv", () => {
	test("requires a postgres DATABASE_URL and treats an empty GITHUB_TOKEN as absent", () => {
		const env = loadEnv({ DATABASE_URL: "postgresql://u:p@localhost:5432/db", GITHUB_TOKEN: "" });
		expect(env.GITHUB_TOKEN).toBeUndefined();
		expect(() => loadEnv({})).toThrow(/DATABASE_URL/);
	});

	test("never echoes secret values in validation errors", () => {
		let message = "";
		try {
			loadEnv({ DATABASE_URL: "mysql://user:hunter2@host/db" });
		} catch (error) {
			message = (error as Error).message;
		}
		expect(message).toContain("DATABASE_URL");
		expect(message).not.toContain("hunter2");
	});
});
