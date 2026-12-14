import { createEnv } from "@t3-oss/env-core";
import { z } from "zod";

/**
 * Server-only environment. Import this module only from `*.server.ts` files:
 * the database URL must never reach the client bundle.
 */
export const env = createEnv({
	server: {
		DATABASE_URL: z.url().startsWith("postgres"),
	},
	runtimeEnv: process.env,
	emptyStringAsUndefined: true,
});
