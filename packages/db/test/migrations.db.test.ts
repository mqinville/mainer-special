/**
 * Upgrade tests for the migrations that rewrite stored rows (0003 game id type,
 * 0005 game-log team codes): run only when MAINER_DB_TEST_URL is set. Each case
 * creates and drops its own throwaway database on that server, so the scratch
 * database itself is untouched.
 */
import { describe, expect, test } from "bun:test";
import { cp, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import type { Sql } from "postgres";
import { createDb, type Database } from "../src/client.ts";

const TEST_URL = process.env.MAINER_DB_TEST_URL;
const MIGRATIONS = resolve(import.meta.dir, "../drizzle");

/** A throwaway database migrated through `lastIdx` only. */
async function withDatabaseAt(lastIdx: number, body: (db: Database, sql: Sql) => Promise<void>) {
	const folder = await mkdtemp(join(tmpdir(), "mainer-migrations-"));
	const admin = createDb(TEST_URL, 1);
	const name = `mainer_migration_${crypto.randomUUID().replaceAll("-", "")}`;
	try {
		await cp(MIGRATIONS, folder, { recursive: true });
		const path = join(folder, "meta/_journal.json");
		const journal = JSON.parse(await readFile(path, "utf8")) as { entries: { idx: number }[] };
		journal.entries = journal.entries.filter((entry) => entry.idx <= lastIdx);
		await writeFile(path, JSON.stringify(journal));
		await admin.sql`CREATE DATABASE ${admin.sql(name)}`;
		const url = new URL(TEST_URL as string);
		url.pathname = `/${name}`;
		const { db, sql } = createDb(url.href, 1);
		try {
			await migrate(db, { migrationsFolder: folder });
			await body(db, sql);
		} finally {
			await sql.end();
		}
	} finally {
		await admin.sql`DROP DATABASE IF EXISTS ${admin.sql(name)}`;
		await admin.sql.end();
		await rm(folder, { recursive: true, force: true });
	}
}

/** The database error that made the pending migrations fail, or null. */
const migrationFailure = (db: Database) =>
	migrate(db, { migrationsFolder: MIGRATIONS }).then(
		() => null,
		(error: Error) => `${error.message} ${error.cause}`,
	);

describe.skipIf(!TEST_URL)("Game id migration", () => {
	/** A database at migration 0002 holding one row per text id table. */
	const withOldDatabase = (gameId: string, body: (db: Database, sql: Sql) => Promise<void>) =>
		withDatabaseAt(2, async (db, sql) => {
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
		});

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
			expect(await migrationFailure(db)).toContain('invalid input syntax for type bigint: "not-a-game"');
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

describe.skipIf(!TEST_URL)("Game-log team code migration", () => {
	const skater = (sql: Sql, id: string, team: string, opponent: string) =>
		sql`INSERT INTO skater_game_logs (source_player_id, game_date, team, opponent, season, player, position, goals, assists, points, shots, blocks)
			VALUES (${id}, '1999-01-01', ${team}, ${opponent}, '1998-99', 'S', 'C', 1, 2, 3, 4, 5)`;
	const goalie = (sql: Sql, id: string, team: string, opponent: string | null) =>
		sql`INSERT INTO goalie_game_logs (source_player_id, game_date, team, opponent, row)
			VALUES (${id}, '1999-01-01', ${team}, ${opponent}, jsonb_build_object('Team', ${team}::text))`;
	const codes = async (sql: Sql, table: string) =>
		(
			await sql`SELECT source_player_id AS id, trim(team) AS team, opponent FROM ${sql(table)} ORDER BY source_player_id, team`
		).map((row) => [row.id, row.team, row.opponent]);

	test("MON and NJ become MTL and NJD in team and opponent; everything else is kept", async () => {
		await withDatabaseAt(4, async (db, sql) => {
			await skater(sql, "1", "MON", "NJ");
			await skater(sql, "2", "NJ", "BOS");
			await skater(sql, "3", "BOS", "MON");
			await skater(sql, "4", "TOR", "OTT");
			await goalie(sql, "1", "NJ", "MON");
			await goalie(sql, "2", "TOR", "NJ");
			await goalie(sql, "3", "MON", null);
			await migrate(db, { migrationsFolder: MIGRATIONS });
			expect(await codes(sql, "skater_game_logs")).toEqual([
				["1", "MTL", "NJD"],
				["2", "NJD", "BOS"],
				["3", "BOS", "MTL"],
				["4", "TOR", "OTT"],
			]);
			expect(await codes(sql, "goalie_game_logs")).toEqual([
				["1", "NJD", "MTL"],
				["2", "TOR", "NJD"],
				["3", "MTL", null],
			]);
			const [stats] = await sql`SELECT goals, assists, points, shots, blocks FROM skater_game_logs LIMIT 1`;
			expect(stats).toEqual({ goals: 1, assists: 2, points: 3, shots: 4, blocks: 5 });
			const [{ verbatim }] =
				await sql`SELECT row->>'Team' AS verbatim FROM goalie_game_logs WHERE source_player_id = '1'`;
			expect(verbatim).toBe("NJ");
		});
	}, 30_000);

	test("a row already stored under the NHL code aborts the migration and nothing changes", async () => {
		for (const [table, insert] of [
			["skater_game_logs", skater],
			["goalie_game_logs", goalie],
		] as const) {
			await withDatabaseAt(4, async (db, sql) => {
				await skater(sql, "0", "NJ", "MON");
				await insert(sql, "1", "MON", "BOS");
				await insert(sql, "1", "MTL", "BOS");
				const skaters = await codes(sql, "skater_game_logs");
				const goalies = await codes(sql, "goalie_game_logs");
				expect(await migrationFailure(db)).toContain(`duplicate key value violates unique constraint "${table}`);
				expect(await codes(sql, "skater_game_logs")).toEqual(skaters);
				expect(await codes(sql, "goalie_game_logs")).toEqual(goalies);
			});
		}
	}, 30_000);
});
