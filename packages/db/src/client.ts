import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import { z } from "zod";
import * as schema from "./schema.ts";

/** Server-only. Never import this module from client code. */
const EnvSchema = z.object({
	DATABASE_URL: z.string().url().startsWith("postgres"),
});

export type Database = ReturnType<typeof createDb>["db"];

/**
 * Direct Postgres connection. `prepare: false` keeps it compatible with the
 * Supabase transaction pooler (port 6543), which does not support prepared statements.
 */
export function createDb(url: string = EnvSchema.parse(process.env).DATABASE_URL, max = 5) {
	const sqlClient = postgres(url, { prepare: false, max, onnotice: () => {} });
	return { db: drizzle(sqlClient, { schema }), sql: sqlClient };
}
