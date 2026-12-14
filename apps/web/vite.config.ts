import { fileURLToPath } from "node:url";
import tailwindcss from "@tailwindcss/vite";
import { tanstackStart } from "@tanstack/react-start/plugin/vite";
import viteReact from "@vitejs/plugin-react";
import { defineConfig, loadEnv } from "vite";

const repoRoot = fileURLToPath(new URL("../..", import.meta.url));

export default defineConfig(({ mode }) => {
	// Server-only variables (DATABASE_URL) live in the repo-root .env; already-set
	// process variables win. Only VITE_-prefixed values ever reach the client.
	for (const [key, value] of Object.entries(loadEnv(mode, repoRoot, ""))) process.env[key] ??= value;
	return {
		resolve: { tsconfigPaths: true },
		plugins: [tailwindcss(), tanstackStart(), viteReact()],
	};
});
