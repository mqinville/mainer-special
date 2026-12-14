# web — Mainer Special research site

TanStack Start + React on Bun. It reads stored research from Postgres (`@mainer/db`) and renders:

- `/` → redirects to today's America/Toronto slate, `/slate/<YYYY-MM-DD>`
- `/slate/$day`: the matchup screen (hobby briefing when stored, otherwise pregame research), plus the prospective screening audit
- `/observatory`: the Data Observatory, built from the latest publishable collector snapshot

Filters live in the URL (`?game=…&market=…&min=…&shortlistMarket=…` on the slate page; `?a=…&b=…&window=…&market=…&playerWindow=…&q=…` on the observatory).

## Setup

`DATABASE_URL` is read from the repo-root `.env` (see `.env.example`). It is server-only and never reaches the client bundle.

```bash
bun install          # at the repo root
```

## Develop

```bash
bun run dev          # bun --bun vite dev --port 3000
```

## Production (Bun, no adapter)

```bash
bun run build        # vite build → dist/client + dist/server
bun run start        # Bun.serve (server.ts): static dist/client, everything else → dist/server/server.js
```

`PORT` overrides the default 3000. On startup the server logs `[web] Bun <version> serving …`; the page footer also shows the server runtime.

## Checks

```bash
bun test                     # render tests (bun:test + react-dom/server) on the fixture documents
bunx tsc --noEmit -p .
bunx biome check .
```

UI components come from shadcn/ui (`bunx --bun shadcn@latest add <name>`, aliases `#/…`); icons are lucide-react only. NHL team logos are the only images.
