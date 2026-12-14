/**
 * Detect loss of already delivered same-day research before replacing a
 * published hobby briefing (port of scripts/hobby_coverage.py). The DB's
 * non-degrading rule compares `coverageKeys` sets.
 */
import { ValueError } from "./errors.ts";

type Json = Record<string, unknown>;
type Path = (string | number | null)[];
const isObject = (value: unknown): value is Json =>
	typeof value === "object" && value !== null && !Array.isArray(value);

function* fields(value: unknown, prefix: Path): Generator<Path> {
	if (isObject(value)) {
		for (const [key, child] of Object.entries(value)) yield* fields(child, [...prefix, key]);
	} else if (Array.isArray(value)) {
		for (const [index, child] of value.entries()) yield* fields(child, [...prefix, index]);
	} else if (value !== null && value !== undefined && value !== "") {
		yield prefix;
	}
}

const teamsOf = (briefing: Json, kind: string): Json => {
	const section = Object.hasOwn(briefing, kind) ? briefing[kind] : {};
	return (isObject(section) && isObject(section.teams) ? section.teams : {}) as Json;
};

/** Every populated evidence path of a hobby briefing, as Python tuples. */
function* coverage(payload: { briefing: unknown }): Generator<Path> {
	const briefing = payload.briefing as Json;
	for (const row of briefing.games as Json[]) {
		const game = row.game as Json;
		const key: Path = [String(game.id), game.away as string, game.home as string];
		yield [...key, "schedule"];
		for (const field of ["away_team", "home_team", "last10_form", "team_logos", "all_situations_pressure"]) {
			yield* fields(row[field], [...key, field]);
		}
		const opportunities = (Object.hasOwn(row, "player_opportunities") ? row.player_opportunities : {}) as Json;
		for (const [team, candidates] of Object.entries(opportunities)) {
			for (const entry of candidates as Json[]) {
				const player = (entry.source_player_id || entry.player || null) as string | null;
				for (const field of ["l5_hits", "l10_hits", "deployment"]) {
					yield* fields(entry[field], [...key, team, player, entry.market as string, field]);
				}
			}
		}
	}
	for (const kind of ["lineup_profiles", "coaching_profiles"]) {
		for (const [team, entry] of Object.entries(teamsOf(briefing, kind))) yield* fields(entry, [kind, team]);
	}
}

/** Sorted, unique JSON-encoded coverage tuples of a hobby briefing envelope. */
export function coverageKeys(payload: { briefing: unknown }): string[] {
	return [...new Set(Array.from(coverage(payload), (path) => JSON.stringify(path)))].sort();
}

const GROUPED_KINDS: Record<string, true> = { lineup_profiles: true, coaching_profiles: true };

/** Throws unless `candidate` keeps every same-day evidence path `current` already published. */
export function requireNondegrading(
	current: { slate_date_eastern: string; briefing: unknown },
	candidate: { slate_date_eastern: string; briefing: unknown },
): void {
	const oldDay = current.slate_date_eastern;
	const newDay = candidate.slate_date_eastern;
	if (oldDay > newDay) throw new ValueError("Published hobby slate is newer than the upload candidate");
	if (oldDay !== newDay) return;
	const kept = new Set(coverageKeys(candidate));
	const counts = new Map<string, number>();
	for (const encoded of coverageKeys(current)) {
		if (kept.has(encoded)) continue;
		const key = JSON.parse(encoded) as Path;
		const group = String(GROUPED_KINDS[String(key[0])] ? key[0] : key[3]);
		counts.set(group, (counts.get(group) ?? 0) + 1);
	}
	if (counts.size) {
		const repr = [...counts].map(([group, count]) => `'${group}': ${count}`).join(", ");
		throw new ValueError(`Keeping published hobby briefing: candidate lost same-day evidence {${repr}}`);
	}
}
