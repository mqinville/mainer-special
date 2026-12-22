/**
 * Runs the real CLIs over the recorded day with `player_identity` missing. Only
 * when MAINER_DB_TEST_URL is set; freezes are permanent, so the test creates and
 * drops its own throwaway database on that server.
 */
import { describe, expect, test } from "bun:test";
import { resolve } from "node:path";
import { createDb } from "@mainer/db/client";
import { migrate } from "drizzle-orm/postgres-js/migrator";

const TEST_URL = process.env.MAINER_DB_TEST_URL;
const ROOT = resolve(import.meta.dir, "../../..");
const DAY = "2026-12-13";

async function runCli(name: string, databaseUrl: string) {
	const child = Bun.spawn(
		[process.execPath, `packages/ingest/src/cli/${name}.ts`, "--day", DAY, "--replay", `packages/core/fixtures/${DAY}`],
		{ cwd: ROOT, env: { ...process.env, DATABASE_URL: databaseUrl }, stdout: "pipe", stderr: "pipe" },
	);
	const [stdout, stderr, exitCode] = await Promise.all([
		new Response(child.stdout).text(),
		new Response(child.stderr).text(),
		child.exited,
	]);
	return { exitCode, stderr, summary: JSON.parse(stdout.trim().split("\n").at(-1) ?? "null") };
}

describe.skipIf(!TEST_URL)("Failed player_identity refresh", () => {
	test("every CLI ends partial with exit 0, and the pregame shortlist is still frozen", async () => {
		const admin = createDb(TEST_URL, 1);
		const name = `mainer_identity_${crypto.randomUUID().replaceAll("-", "")}`;
		try {
			await admin.sql`CREATE DATABASE ${admin.sql(name)}`;
			const url = new URL(TEST_URL as string);
			url.pathname = `/${name}`;
			const { db, sql } = createDb(url.href, 1);
			try {
				await migrate(db, { migrationsFolder: resolve(ROOT, "packages/db/drizzle") });
				await sql`ALTER TABLE player_identity RENAME TO player_identity_gone`;
				for (const cli of ["snapshot", "backtest", "slate"]) {
					const run = await runCli(cli, url.href);
					expect({ cli, exitCode: run.exitCode, status: run.summary.status }).toEqual({
						cli,
						exitCode: 0,
						status: "partial",
					});
					expect(run.summary.player_identity).toEqual({
						status: "unavailable",
						error: expect.stringContaining('relation "player_identity" does not exist'),
					});
					expect(run.stderr).toContain("Player identity: refresh failed");
					if (cli === "backtest") expect(run.summary.new_archive).toBe(DAY);
					if (cli === "slate") expect(run.summary.briefing_promoted).toBe(true);
				}
				const [{ count }] = await sql`SELECT count(*)::int AS count FROM pregame_candidates WHERE slate_day = ${DAY}`;
				expect(count).toBeGreaterThan(0);
			} finally {
				await sql.end();
			}
		} finally {
			await admin.sql`DROP DATABASE IF EXISTS ${admin.sql(name)}`;
			await admin.sql.end();
		}
	}, 120_000);
});
