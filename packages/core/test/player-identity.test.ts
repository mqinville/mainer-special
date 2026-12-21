import { describe, expect, test } from "bun:test";
import { matchPlayerIdentities, type OfficialAppearance, type ProviderAppearance } from "../src/player-identity.ts";

const provider = (id: string, name: string, overrides: Partial<ProviderAppearance> = {}): ProviderAppearance => ({
	source_player_id: id,
	name,
	date: "2026-12-01",
	team: "BOS",
	position: "C",
	...overrides,
});
const official = (id: number, name: string, overrides: Partial<OfficialAppearance> = {}): OfficialAppearance => ({
	nhl_player_id: id,
	name,
	date: "2026-12-01",
	team: "BOS",
	position: "F",
	...overrides,
});
const pairs = (p: ProviderAppearance[], o: OfficialAppearance[]) =>
	matchPlayerIdentities(p, o).matches.map((m) => [m.source_player_id, m.nhl_player_id, m.matched_games]);

describe("PlayerIdentity", () => {
	test("initial and surname match across accents, double initials, compound names and unspaced abbreviations", () => {
		const result = pairs(
			[
				provider("1", "Tim Stutzle"),
				provider("2", "J.T. Miller"),
				provider("3", "Pierre-Luc Dubois"),
				provider("4", "Jiri Kulich"),
				provider("5", "James van Riemsdyk"),
				provider("6", "Jeremy Swayman", { position: "G" }),
			],
			[
				official(11, "T. Stützle"),
				official(12, "J. Miller"),
				official(13, "P. Dubois"),
				official(14, "J.Kulich"),
				official(15, "J. van Riemsdyk"),
				official(16, "J. Swayman", { position: "G" }),
			],
		);
		expect(result).toEqual([
			["1", 11, 1],
			["2", 12, 1],
			["3", 13, 1],
			["4", 14, 1],
			["5", 15, 1],
			["6", 16, 1],
		]);
	});

	test("provider team codes reach the official team", () => {
		expect(
			pairs(
				[provider("1", "Nick Suzuki", { team: "MON" }), provider("2", "Jake Allen", { team: "NJ", position: "G" })],
				[official(11, "N. Suzuki", { team: "MTL" }), official(12, "J. Allen", { team: "NJD", position: "G" })],
			),
		).toEqual([
			["1", 11, 1],
			["2", 12, 1],
		]);
	});

	test("another team, date or initial is not a match, and only covered players count as unmatched", () => {
		const result = matchPlayerIdentities(
			[
				provider("1", "Adam Smith"),
				provider("2", "Bob Jones", { team: "NYR" }),
				provider("3", "Carl Berg", { date: "2026-12-02" }),
			],
			[official(11, "B. Smith"), official(12, "B. Jones"), official(13, "C. Berg")],
		);
		expect(result).toEqual({
			matches: [],
			unmatched: [{ source_player_id: "1", name: "Adam Smith" }],
			without_boxscore: 2,
		});
	});

	test("namesakes who ever share a game stay unmapped even where only one of them played", () => {
		const later = { date: "2026-12-03", team: "DET" };
		const result = matchPlayerIdentities(
			[
				provider("1", "Anton Johansson", { team: "DET", position: "D" }),
				provider("2", "Albert Johansson", { team: "DET", position: "D" }),
				provider("1", "Anton Johansson", { ...later, position: "D" }),
			],
			[official(11, "A. Johansson", { ...later, position: "D" })],
		);
		expect(result.matches).toEqual([]);
		expect(result.unmatched).toEqual([{ source_player_id: "1", name: "Anton Johansson" }]);
	});

	test("one provider id covering two official namesakes stays unmapped", () => {
		const both = [official(11, "E. Pettersson"), official(12, "E. Pettersson", { position: "D" })];
		const games = [
			provider("1", "Elias Pettersson"),
			provider("1", "Elias Pettersson", { date: "2026-12-03" }),
			provider("1", "Elias Pettersson", { date: "2026-12-05" }),
		];
		expect(pairs(games.slice(0, 1), both)).toEqual([]);
		// Position group alone already refuses the defenseman's solo game.
		expect(pairs(games.slice(1, 2), [official(12, "E. Pettersson", { date: "2026-12-03", position: "D" })])).toEqual(
			[],
		);
		// Two unambiguous games that disagree refute each other.
		expect(
			pairs(games.slice(1), [
				official(11, "E. Pettersson", { date: "2026-12-03" }),
				official(12, "E. Pettersson", { date: "2026-12-05" }),
			]),
		).toEqual([]);
	});

	test("two provider ids claiming one official player both stay unmapped, in either order", () => {
		const p = [provider("1", "Max Domi"), provider("2", "Mark Domi", { date: "2026-12-03" })];
		const o = [official(11, "M. Domi"), official(11, "M. Domi", { date: "2026-12-03" })];
		expect(pairs(p, o)).toEqual([]);
		expect(pairs([...p].reverse(), [...o].reverse())).toEqual([]);
	});

	test("agreeing games accumulate and an unknown position is not matched", () => {
		const next = { date: "2026-12-03" };
		expect(
			pairs(
				[
					provider("1", "Brad Marchand"),
					provider("1", "Brad Marchand", next),
					provider("2", "No Position", { position: "" }),
				],
				[official(11, "B. Marchand"), official(11, "B. Marchand", next), official(12, "N. Position")],
			),
		).toEqual([["1", 11, 2]]);
	});
});
