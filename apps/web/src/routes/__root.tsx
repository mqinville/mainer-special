import type { QueryClient } from "@tanstack/react-query";
import { createRootRouteWithContext, HeadContent, Link, Outlet, Scripts, useParams } from "@tanstack/react-router";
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
		links: [
			{ rel: "preconnect", href: "https://fonts.googleapis.com" },
			{ rel: "preconnect", href: "https://fonts.gstatic.com", crossOrigin: "anonymous" },
			{
				rel: "stylesheet",
				href: "https://fonts.googleapis.com/css2?family=Archivo:ital,wght@0,400;0,500;0,600;0,700;0,800;1,700;1,800&display=swap",
			},
			{ rel: "stylesheet", href: appCss },
		],
	}),
	shellComponent: RootDocument,
	component: RootLayout,
});

const NAV_LINK =
	"px-3 py-2.5 text-sm font-medium text-muted-foreground no-underline hover:text-foreground data-[status=active]:font-semibold data-[status=active]:text-foreground";

/** Header links keep the Eastern day being viewed; elsewhere they lead to today's pages. */
function PrimaryNav() {
	const { day } = useParams({ strict: false });
	const slate = day ? ({ to: "/slate/$day", params: { day } } as const) : ({ to: "/" } as const);
	const leads = day ? ({ to: "/leads/$day", params: { day } } as const) : ({ to: "/leads" } as const);
	const record = day ? ({ to: "/track-record/$day", params: { day } } as const) : ({ to: "/track-record" } as const);
	return (
		<nav aria-label="Primary" className="flex flex-1 flex-wrap gap-1">
			<Link {...slate} search={{}} className={NAV_LINK} activeOptions={{ includeSearch: false }}>
				Slate
			</Link>
			<Link {...leads} search={{}} className={NAV_LINK} activeOptions={{ includeSearch: false }}>
				Player leads
			</Link>
			<Link {...record} className={NAV_LINK}>
				Track record
			</Link>
			<Link to="/observatory" className={NAV_LINK}>
				Data Observatory
			</Link>
		</nav>
	);
}

function RootLayout() {
	return (
		<>
			<header className="border-b border-rule">
				<div className="mx-auto flex min-h-16 max-w-[1240px] flex-wrap items-center gap-x-8 gap-y-2 px-4 sm:px-8">
					<Link to="/" className="flex items-center gap-2.5 text-foreground no-underline hover:text-foreground">
						<span
							aria-hidden="true"
							className="inline-flex size-8 items-center justify-center bg-brand text-[15px] font-extrabold tracking-tight text-brand-foreground italic"
						>
							MS
						</span>
						<span className="text-lg font-bold tracking-tight">Mainer Special</span>
					</Link>
					<PrimaryNav />
				</div>
			</header>
			<main className="mx-auto max-w-[1240px] px-4 pt-6 pb-16 sm:px-8">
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
