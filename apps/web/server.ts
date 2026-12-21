/**
 * Production server under Bun (no deployment adapter): serves the built client
 * assets from dist/client and hands every other request to the TanStack Start
 * server entry built at dist/server/server.js.
 *
 *   bun run build && bun run start
 */
import { join, normalize, sep } from "node:path";

interface ServerEntry {
	fetch: (request: Request) => Response | Promise<Response>;
}

const root = import.meta.dir;
const clientDir = join(root, "dist", "client");
// Dynamic import: dist/server/server.js is a build artifact that does not exist at typecheck time,
// so it has no static types; its default export is the Start server entry ({ fetch }).
const { default: entry } = (await import(join(root, "dist", "server", "server.js"))) as { default: ServerEntry };
const port = Number(process.env.PORT ?? 3000);

/** A built client file for the request path, or null (never escapes dist/client). */
async function staticFile(pathname: string): Promise<Response | null> {
	if (pathname === "/" || pathname.endsWith("/")) return null;
	let decoded: string;
	try {
		decoded = decodeURIComponent(pathname);
	} catch {
		return null;
	}
	const path = normalize(join(clientDir, decoded));
	if (!path.startsWith(clientDir + sep)) return null;
	const file = Bun.file(path);
	if (!(await file.exists())) return null;
	const immutable = pathname.startsWith("/assets/");
	return new Response(file, {
		headers: { "Cache-Control": immutable ? "public, max-age=31536000, immutable" : "public, max-age=3600" },
	});
}

const server = Bun.serve({
	port,
	async fetch(request) {
		const { pathname } = new URL(request.url);
		if (request.method === "GET" || request.method === "HEAD") {
			const asset = await staticFile(pathname);
			if (asset) return asset;
		}
		return entry.fetch(request);
	},
});

console.info(`[web] Bun ${Bun.version} serving ${server.url.href}`);
