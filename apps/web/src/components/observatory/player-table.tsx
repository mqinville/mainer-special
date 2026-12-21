import type { Market } from "@mainer/core/schemas/derived";
import {
	createColumnHelper,
	createSortedRowModel,
	rowSortingFeature,
	type SortingState,
	sortFn_alphanumeric,
	sortFn_basic,
	tableFeatures,
	useTable,
} from "@tanstack/react-table";
import { ArrowDown, ArrowUp, ArrowUpDown } from "lucide-react";
import { useMemo, useState } from "react";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "#/components/ui/table";
import type { ObservatoryPlayer } from "#/lib/documents";
import { fixed, percent } from "#/lib/research";
import { cn } from "#/lib/utils";

export const PLAYER_ROW_LIMIT = 120;

export interface ConsistencyRow {
	id: string;
	player: string;
	team: string;
	/** Undefined when the player lacks a full window: unavailable, never zero. */
	hits: number | undefined;
	games: number | undefined;
	rate: number | undefined;
	mean: number | undefined;
}

/** Legacy filter + order: name/team search, then rate desc, mean desc, name. */
export function consistencyRows(
	players: ObservatoryPlayer[],
	market: Market,
	window: "l5" | "l10",
	query: string,
): ConsistencyRow[] {
	const search = query.trim().toLowerCase();
	return players
		.filter((p) => `${p.player} ${p.latest_team}`.toLowerCase().includes(search))
		.map((p, index): ConsistencyRow => {
			const cell = p[window]?.[market];
			return {
				id: `${p.source_player_id}:${index}`,
				player: p.player,
				team: p.latest_team,
				hits: cell?.hits,
				games: cell?.games,
				rate: cell?.rate,
				mean: cell?.mean,
			};
		})
		.sort(
			(a, b) => (b.rate ?? -1) - (a.rate ?? -1) || (b.mean ?? -1) - (a.mean ?? -1) || a.player.localeCompare(b.player),
		);
}

const features = tableFeatures({
	rowSortingFeature,
	sortedRowModel: createSortedRowModel(),
	sortFns: { alphanumeric: sortFn_alphanumeric, basic: sortFn_basic },
});
const helper = createColumnHelper<typeof features, ConsistencyRow>();
const dash = <span className="text-muted-foreground">—</span>;
const columns = helper.columns([
	helper.accessor("player", { header: "Player", sortFn: "alphanumeric" }),
	helper.accessor("team", {
		header: "Team",
		sortFn: "alphanumeric",
		cell: (info) => <span className="rounded border bg-muted px-1.5 py-0.5 text-[11px]">{info.getValue()}</span>,
	}),
	helper.accessor("hits", {
		header: "Hits",
		sortFn: "basic",
		sortUndefined: "last",
		sortDescFirst: true,
		cell: (info) =>
			info.row.original.hits === undefined ? dash : `${info.row.original.hits}/${info.row.original.games}`,
	}),
	helper.accessor("rate", {
		header: "Rate",
		sortFn: "basic",
		sortUndefined: "last",
		sortDescFirst: true,
		cell: (info) => {
			const rate = info.getValue();
			return rate === undefined ? dash : percent(rate, 0);
		},
	}),
	helper.accessor("mean", {
		header: "Avg",
		sortFn: "basic",
		sortUndefined: "last",
		sortDescFirst: true,
		cell: (info) => {
			const mean = info.getValue();
			return mean === undefined ? dash : fixed(mean, 2);
		},
	}),
]);

const NUMERIC: Record<string, true> = { hits: true, rate: true, mean: true };

/** Sortable player consistency table; the first 120 rows are shown, like the legacy observatory. */
export function PlayerConsistencyTable({ rows }: { rows: ConsistencyRow[] }) {
	const [sorting, setSorting] = useState<SortingState>([]);
	const data = useMemo(() => rows, [rows]);
	const table = useTable({ features, columns, data, state: { sorting }, onSortingChange: setSorting });
	const shown = table.getRowModel().rows.slice(0, PLAYER_ROW_LIMIT);
	return (
		<>
			<p className="text-xs text-muted-foreground" id="playerCount">
				Showing {Math.min(rows.length, PLAYER_ROW_LIMIT)} of {rows.length} matching skaters. Full window required for a
				rate.
			</p>
			<div className="mt-2 max-h-[640px] overflow-auto">
				<Table className="text-xs">
					<TableHeader>
						{table.getHeaderGroups().map((group) => (
							<TableRow key={group.id}>
								{group.headers.map((header) => {
									const sorted = header.column.getIsSorted();
									const Icon = sorted === "asc" ? ArrowUp : sorted === "desc" ? ArrowDown : ArrowUpDown;
									return (
										<TableHead
											key={header.id}
											className={cn(NUMERIC[header.column.id] && "text-right")}
											aria-sort={sorted === "asc" ? "ascending" : sorted === "desc" ? "descending" : "none"}
										>
											<button
												type="button"
												onClick={header.column.getToggleSortingHandler()}
												className="inline-flex items-center gap-1 rounded outline-none hover:text-foreground focus-visible:ring-[3px] focus-visible:ring-ring/50"
											>
												<table.FlexRender header={header} />
												<Icon aria-hidden="true" className="size-3" />
											</button>
										</TableHead>
									);
								})}
							</TableRow>
						))}
					</TableHeader>
					<TableBody id="players">
						{shown.map((row) => (
							<TableRow key={row.id}>
								{row.getAllCells().map((cell) => (
									<TableCell key={cell.id} className={cn(NUMERIC[cell.column.id] && "text-right tabular-nums")}>
										<table.FlexRender cell={cell} />
									</TableCell>
								))}
							</TableRow>
						))}
					</TableBody>
				</Table>
			</div>
		</>
	);
}
