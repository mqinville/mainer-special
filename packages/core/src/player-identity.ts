/**
 * Game-log provider `source_player_id` → official NHL `playerId`.
 *
 * NHL boxscores abbreviate given names ("Z. Werenski"), so a match is first
 * initial + full surname for the same team and date, in the same position
 * group, one-to-one. Namesakes who ever share a team's game, a position-group
 * mismatch, or games pointing at different players leave everyone involved
 * unmapped: an id is never guessed from the remaining games.
 */
import { canonical } from "./collect.ts";
import { normalizedName } from "./names.ts";

export type PositionGroup = "F" | "D" | "G";

export interface ProviderAppearance {
	source_player_id: string;
	date: string;
	team: string;
	name: string;
	/** Provider position ("C", "W", "D", "G", …). */
	position: string;
}

export interface OfficialAppearance {
	nhl_player_id: number;
	date: string;
	team: string;
	name: string;
	position: string;
}

export interface PlayerIdentityMatch {
	source_player_id: string;
	nhl_player_id: number;
	matched_games: number;
}

export interface PlayerIdentityResult {
	matches: PlayerIdentityMatch[];
	/** Provider players with a game in a known boxscore but no unambiguous match. */
	unmatched: { source_player_id: string; name: string }[];
	/** Provider players none of whose games has a known boxscore. */
	without_boxscore: number;
}

/** Provider codes `canonical` does not translate (it is pinned by the golden baselines). */
const PROVIDER_TEAMS: Readonly<Record<string, string>> = { MON: "MTL", NJ: "NJD" };

function providerTeam(team: string): string {
	const code = canonical(team);
	return PROVIDER_TEAMS[code] ?? code;
}

function positionGroup(position: string): PositionGroup | null {
	if (position === "D" || position === "G") return position;
	return /^[CWLRF]/.test(position) ? "F" : null;
}

/** "Zach Werenski" / "J.T. Miller" → initial + surname. */
const FULL_NAME = /^(\p{L})\S*\s+(.+)$/u;
/** "Z. Werenski" / "J.Kulich" → initial + surname. */
const ABBREVIATED_NAME = /^(\p{L})\.\s*(.+)$/u;

function nameKey(name: string, format: RegExp): string | null {
	const parts = format.exec(name.trim());
	if (!parts) return null;
	const initial = normalizedName(parts[1]);
	const surname = normalizedName(parts[2]);
	return initial && surname ? `${initial} ${surname}` : null;
}

function groupBy<T>(items: readonly T[], keyOf: (item: T) => string | null): Map<string, T[]> {
	const groups = new Map<string, T[]>();
	for (const item of items) {
		const key = keyOf(item);
		if (key === null) continue;
		const group = groups.get(key);
		if (group) group.push(item);
		else groups.set(key, [item]);
	}
	return groups;
}

export function matchPlayerIdentities(
	provider: readonly ProviderAppearance[],
	official: readonly OfficialAppearance[],
): PlayerIdentityResult {
	const gameKey = (date: string, team: string) => `${date}|${team}`;
	const covered = new Set(official.map((o) => gameKey(o.date, o.team)));
	const officialByName = groupBy(official, (o) => {
		const name = nameKey(o.name, ABBREVIATED_NAME);
		return name && `${gameKey(o.date, o.team)}|${name}`;
	});
	const providerByName = groupBy(provider, (p) => {
		const name = nameKey(p.name, FULL_NAME);
		return name && `${gameKey(p.date, providerTeam(p.team))}|${name}`;
	});

	const rejectedSources = new Set<string>();
	const rejectedOfficial = new Set<number>();
	for (const group of providerByName.values()) {
		if (group.length > 1) for (const p of group) rejectedSources.add(p.source_player_id);
	}
	for (const group of officialByName.values()) {
		if (group.length > 1) for (const o of group) rejectedOfficial.add(o.nhl_player_id);
	}

	/** source id → its only NHL id so far and the number of games agreeing on it. */
	const links = new Map<string, { nhlPlayerId: number; games: number }>();
	const sourceOf = new Map<number, string>();
	for (const [key, sources] of providerByName) {
		const candidates = officialByName.get(key);
		if (!candidates) continue;
		for (const { source_player_id: source, position } of sources) {
			for (const { nhl_player_id: nhlPlayerId, position: officialPosition } of candidates) {
				const group = positionGroup(position);
				const link = links.get(source);
				const owner = sourceOf.get(nhlPlayerId);
				if (group === null || group !== positionGroup(officialPosition) || (link && link.nhlPlayerId !== nhlPlayerId)) {
					rejectedSources.add(source);
					rejectedOfficial.add(nhlPlayerId);
				}
				if (owner !== undefined && owner !== source) rejectedOfficial.add(nhlPlayerId);
				if (link) {
					if (link.nhlPlayerId === nhlPlayerId) link.games++;
				} else links.set(source, { nhlPlayerId, games: 1 });
				if (owner === undefined) sourceOf.set(nhlPlayerId, source);
			}
		}
	}

	const matches: PlayerIdentityMatch[] = [];
	for (const [source, { nhlPlayerId, games }] of links) {
		if (rejectedSources.has(source) || rejectedOfficial.has(nhlPlayerId)) continue;
		matches.push({ source_player_id: source, nhl_player_id: nhlPlayerId, matched_games: games });
	}
	const bySource = (a: { source_player_id: string }, b: { source_player_id: string }) =>
		a.source_player_id < b.source_player_id ? -1 : a.source_player_id > b.source_player_id ? 1 : 0;
	matches.sort(bySource);

	const mapped = new Set(matches.map((m) => m.source_player_id));
	const seen = new Set<string>();
	const unmatched = new Map<string, string>();
	for (const p of provider) {
		seen.add(p.source_player_id);
		if (!mapped.has(p.source_player_id) && covered.has(gameKey(p.date, providerTeam(p.team)))) {
			unmatched.set(p.source_player_id, p.name);
		}
	}
	return {
		matches,
		unmatched: [...unmatched].map(([source_player_id, name]) => ({ source_player_id, name })).sort(bySource),
		without_boxscore: seen.size - mapped.size - unmatched.size,
	};
}
