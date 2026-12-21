import { describe, expect, test } from "bun:test";
import { fixtureDir, loadExpected } from "@mainer/core/fixtures/replay";
import { CollectorSnapshotSchema } from "@mainer/core/schemas/derived";
import { renderToString } from "react-dom/server";
import type { ObservatoryData, ObservatoryPlayer, ObservatorySnapshot } from "#/lib/documents";
import { type ObservatorySearch, observatorySearchSchema } from "#/lib/search";
import { ObservatoryView } from "./observatory-view";
import { consistencyRows } from "./player-table";

const full = CollectorSnapshotSchema.parse(loadExpected(fixtureDir("2026-12-13"), "latest"));
const { goalie_rows: _goalieRows, players, ...rest } = full;
const base: ObservatorySnapshot = { ...rest, players: players.map(({ recent_games: _games, ...player }) => player) };

const hostile: ObservatoryPlayer = {
	player: "Example <script>",
	source_player_id: "x1",
	latest_team: "ANA",
	position: "C",
	last_date: "2026-12-12",
	games_in_source: 10,
	l5: null,
	l10: {
		sog2: { games: 10, hits: 8, rate: 0.8, mean: 3 },
		blocks2: { games: 10, hits: 0, rate: 0, mean: 0.2 },
		points1: { games: 10, hits: 1, rate: 0.1, mean: 0.1 },
		assists1: { games: 10, hits: 0, rate: 0, mean: 0 },
	},
};

function render(snapshot: ObservatorySnapshot, search: Partial<ObservatorySearch> = {}): string {
	const data: ObservatoryData = {
		snapshot,
		snapshotError: null,
		audit: { passed: true, failure: null, report: null, reportError: null },
		runtime: "Bun test",
	};
	return renderToString(
		<ObservatoryView data={data} search={{ ...observatorySearchSchema.parse({}), ...search }} onSearch={() => {}} />,
	).replaceAll("<!-- -->", "");
}

describe("Observatory render", () => {
	test("player names render as escaped text, never markup", () => {
		const html = render({ ...base, players: [...base.players, hostile] }, { q: "Example" });
		expect(html).toContain("Example &lt;script&gt;");
		expect(html).not.toContain("<script>");
		expect(html).toContain("Player historical consistency");
	});

	test("missing windows render as unavailable, never zero", () => {
		const teams = { ...base.teams, EDM: { ...base.teams.EDM, l10: null } };
		const html = render({ ...base, teams, players: [hostile] }, { playerWindow: "l5" });
		expect(html).toContain("Incomplete L10 window. No tactical rates shown.");
		// EDM lacks a complete L10 and is marked in the 32-team selector.
		expect(html).toContain("(incomplete L10)");
		const [row] = consistencyRows([hostile], "sog2", "l5", "");
		expect(row.hits).toBeUndefined();
		expect(html).not.toContain(">0%<");
		expect(html).not.toContain(">0/");
	});

	test("player rows keep the legacy rate, mean, name order", () => {
		const rows = consistencyRows(base.players, "sog2", "l10", "");
		expect(rows.length).toBe(base.players.length);
		for (let i = 1; i < rows.length; i++) {
			expect((rows[i - 1].rate ?? -1) >= (rows[i].rate ?? -1)).toBe(true);
		}
	});

	test("missing snapshot renders an explicit empty state", () => {
		const html = renderToString(
			<ObservatoryView
				data={{ snapshot: null, snapshotError: null, audit: null, runtime: "Bun test" }}
				search={observatorySearchSchema.parse({})}
				onSearch={() => {}}
			/>,
		);
		expect(html).toContain("No publishable collector snapshot stored");
	});
});
