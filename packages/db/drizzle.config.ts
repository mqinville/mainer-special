import { defineConfig } from "drizzle-kit";

/** Exactly one migration owner: this package. Bun loads .env automatically. */
export default defineConfig({
	out: "./drizzle",
	schema: "./src/schema.ts",
	dialect: "postgresql",
	dbCredentials: {
		url: process.env.DATABASE_URL ?? "postgresql://postgres:postgres@127.0.0.1:55322/postgres",
	},
	migrations: { table: "__drizzle_migrations", schema: "drizzle" },
});
