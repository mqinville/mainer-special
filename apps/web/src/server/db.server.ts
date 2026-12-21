import { createDb, type Database } from "@mainer/db/client";
import { env } from "#/env";

let database: Database | undefined;

/** One pooled Postgres connection per server process. */
export function getDb(): Database {
	database ??= createDb(env.DATABASE_URL).db;
	return database;
}
