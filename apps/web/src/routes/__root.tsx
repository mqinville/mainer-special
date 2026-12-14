import type { QueryClient } from "@tanstack/react-query";
import { createRootRouteWithContext, HeadContent, Link, Outlet, Scripts } from "@tanstack/react-router";
import type { ReactNode } from "react";
import appCss from "../styles.css?url";

interface RouterContext {
	queryClient: QueryClient;
}

export const Route = createRootRouteWithContext<RouterContext>()({
	head: () => ({
		meta: [
			{ charSet: "utf-8" },
			{ name: "viewport", content: "width=device-width, initial-scale=1" },
			{ title: "Mainer Special | NHL research" },
			{ name: "color-scheme", content: "dark" },
		],
		links: [{ rel: "stylesheet", href: appCss }],
	}),
	shellComponent: RootDocument,
	component: RootLayout,
});

const NAV_LINK =
	"rounded-md px-2 py-1 text-muted-foreground hover:text-foreground data-[status=active]:text-foreground data-[status=active]:underline underline-offset-4";

function RootLayout() {
	return (
		<>
			<header className="border-b bg-card/60">
				<div className="mx-auto flex max-w-[1360px] flex-wrap items-center justify-between gap-3 px-5 py-3">
					<Link to="/" className="text-lg font-bold">
						Mainer Special <span className="text-sky-400">/ Research</span>
					</Link>
					<nav aria-label="Primary" className="flex gap-2 text-sm">
						<Link to="/" className={NAV_LINK} activeOptions={{ exact: true }}>
							Today's slate
						</Link>
						<Link to="/observatory" className={NAV_LINK}>
							Data Observatory
						</Link>
					</nav>
				</div>
			</header>
			<main className="mx-auto max-w-[1360px] px-5 py-4">
				<Outlet />
			</main>
		</>
	);
}

function RootDocument({ children }: { children: ReactNode }) {
	return (
		<html lang="en" className="dark">
			<head>
				<HeadContent />
			</head>
			<body className="min-h-screen bg-background font-sans text-foreground antialiased">
				{children}
				<Scripts />
			</body>
		</html>
	);
}
