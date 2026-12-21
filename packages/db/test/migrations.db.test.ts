/**
 * Upgrade test for the game id type change (0003): runs only when
 * MAINER_DB_TEST_URL is set. Each case creates and drops its own throwaway
 * database on that server, so the scratch database itself is untouched.
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { cp, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import type { Sql } from "postgres";
import { createDb, type Database } from "../src/client.ts";

const TEST_URL = process.env.MAINER_DB_TEST_URL;
const MIGRATIONS = resolve(import.meta.dir, "../drizzle");
const LAST_TEXT_ID_MIGRATION = 2;

describe.skipIf(!TEST_URL)("Game id migration", () => {
	let before: string;

	beforeAll(async () => {
		before = await mkdtemp(join(tmpdir(), "mainer-migrations-"));
		await cp(MIGRATIONS, before, { recursive: true });
		const path = join(before, "meta/_journal.json");
		const journal = JSON.parse(await readFile(path, "utf8")) as { entries: { idx: number }[] };
		journal.entries = journal.entries.filter((entry) => entry.idx <= LAST_TEXT_ID_MIGRATION);
		await writeFile(path, JSON.stringify(journal));
	});
	afterAll(() => rm(before, { recursive: true, force: true }));

	/** A database at migration 0002 holding one row per text id table. */
	async function withOldDatabase(gameId: string, body: (db: Database, sql: Sql) => Promise<void>) {
		const admin = createDb(TEST_URL, 1);
		const name = `mainer_migration_${crypto.randomUUID().replaceAll("-", "")}`;
		try {
			await admin.sql`CREATE DATABASE ${admin.sql(name)}`;
			const url = new URL(TEST_URL as string);
			url.pathname = `/${name}`;
			const { db, sql } = createDb(url.href, 1);
			try {
				await migrate(db, { migrationsFolder: before });
				await sql.begin(async (tx) => {
					await tx`INSERT INTO pregame_archive (slate_day, schema_version, captured_at, data_snapshot_as_of, method, rules, payload)
						VALUES ('1999-01-01', 'mainer-pregame-v1', now(), '1999-01-01', 'm', 'r', '{}')`;
					await tx`INSERT INTO pregame_candidates (slate_day, ordinal, game_id, start_utc, team, away_team, home_team, player,
						source_player_id, market, l10_hits, l10_games)
						VALUES ('1999-01-01', 0, '1999020001', now(), 'MTL', 'MTL', 'TOR', 'A', '1', 'sog2', 7, 10),
							('1999-01-01', 1, ${gameId}, now(), 'TOR', 'MTL', 'TOR', 'B', '2', 'sog2', 7, 10)`;
				});
				await sql`INSERT INTO team_game_5v5 (team, game_id, game_date, ice_time_seconds) VALUES ('MTL', '1999020001', '1999-01-01', 3000)`;
				await sql`INSERT INTO player_situational_toi VALUES ('1999020001', '8470000', 'MTL', '5on5', 900)`;
				await sql`INSERT INTO verified_final_games VALUES ('1999020001', 'OFF/FINAL', now())`;
				await body(db, sql);
			} finally {
				await sql.end();
			}
		} finally {
			await admin.sql`DROP DATABASE IF EXISTS ${admin.sql(name)}`;
			await admin.sql.end();
		}
	}

	test("existing ids are converted in place and the archive stays insert-only", async () => {
		await withOldDatabase("1999020002", async (db, sql) => {
			await migrate(db, { migrationsFolder: MIGRATIONS });
			const types = await sql`SELECT DISTINCT data_type FROM information_schema.columns
				WHERE table_schema = 'public' AND column_name IN ('game_id', 'nhl_player_id')`;
			expect(types.map((row) => row.data_type)).toEqual(["bigint"]);
			const ids = await sql`SELECT game_id::text AS id FROM pregame_candidates ORDER BY ordinal`;
			expect(ids.map((row) => row.id)).toEqual(["1999020001", "1999020002"]);
			const joined = await sql`SELECT c.ordinal, s.nhl_player_id::text AS player FROM pregame_candidates c
				JOIN team_game_5v5 t ON t.game_id = c.game_id
				JOIN player_situational_toi s ON s.game_id = c.game_id
				JOIN verified_final_games v ON v.game_id = c.game_id`;
			expect([...joined]).toEqual([{ ordinal: 0, player: "8470000" }]);

			for (const statement of [
				"UPDATE pregame_candidates SET game_id = 1",
				"DELETE FROM pregame_candidates",
				"TRUNCATE pregame_candidates",
				"UPDATE pregame_archive SET method = 'x'",
				"DELETE FROM pregame_archive",
				"TRUNCATE pregame_archive CASCADE",
			]) {
				await expect(sql.unsafe(statement).execute()).rejects.toThrow("pregame archive is immutable");
			}
			await expect(
				sql`INSERT INTO pregame_candidates (slate_day, ordinal, game_id, start_utc, team, away_team, home_team, player,
					source_player_id, market, l10_hits, l10_games)
					VALUES ('1999-01-01', 9, 1, now(), 'MTL', 'MTL', 'TOR', 'Late', '1', 'sog2', 1, 10)`.execute(),
			).rejects.toThrow("can only be inserted with their archive");
			const [{ count }] = await sql`SELECT count(*)::int AS count FROM pregame_candidates`;
			expect(count).toBe(2);
		});
	}, 30_000);

	test("an id that is not a number aborts the migration and leaves every row as it was", async () => {
		await withOldDatabase("not-a-game", async (db, sql) => {
			const failure = await migrate(db, { migrationsFolder: MIGRATIONS }).then(
				() => null,
				(error: Error) => `${error.message} ${error.cause}`,
			);
			expect(failure).toContain('invalid input syntax for type bigint: "not-a-game"');
			const ids = await sql`SELECT game_id, pg_typeof(game_id)::text AS type FROM pregame_candidates ORDER BY ordinal`;
			expect([...ids]).toEqual([
				{ game_id: "1999020001", type: "text" },
				{ game_id: "not-a-game", type: "text" },
			]);
			const [{ type }] = await sql`SELECT pg_typeof(game_id)::text AS type FROM player_situational_toi`;
			expect(type).toBe("text");
		});
	}, 30_000);
});
