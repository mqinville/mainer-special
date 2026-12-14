import type { LineupTeam, MatchupFeed, PlayerOpportunity } from "@mainer/core/schemas/derived";
import { z } from "zod";

export const SPECIAL_TEAM_KEYS = ["PP1", "PP2", "PK1", "PK2"] as const;
export type SpecialTeamKey = (typeof SPECIAL_TEAM_KEYS)[number];
const UnitEvidenceSchema = z.looseObject({
	scope: z.string().optional(),
	observed_date: z.string().optional(),
	source_url: z.string().optional(),
});
export type UnitEvidence = z.infer<typeof UnitEvidenceSchema>;
const UnitOverridesSchema = z.record(z.string(), UnitEvidenceSchema);

/** Per-unit override when present, else the team-level special-teams evidence. */
export function unitEvidence(team: LineupTeam | null | undefined, key: SpecialTeamKey): UnitEvidence | null {
	const info = team?.special_teams_evidence;
	if (!info) return null;
	const overrides = UnitOverridesSchema.safeParse(info.unit_overrides);
	return (overrides.success ? overrides.data[key] : undefined) ?? info;
}
export interface PlayerUnit {
	key: SpecialTeamKey;
	scope: "observed_previous_game" | "projected";
	date: string | null;
	url: string;
}

/**
 * Dated PP/PK unit membership for a player (exact-name match). Historical unit
 * membership is descriptive and never changes candidate ranking.
 */
export function specialTeamsForPlayer(feed: MatchupFeed, player: PlayerOpportunity, teamCode: string): PlayerUnit[] {
	const profiles = feed.lineup_profiles;
	if (profiles?.as_of !== feed.slate_date_eastern) return [];
	const team = profiles.teams?.[teamCode];
	if (!team || !Array.isArray(team.special_teams)) return [];
	return SPECIAL_TEAM_KEYS.flatMap((key, index): PlayerUnit[] => {
		const names = team.special_teams?.[index];
		if (!Array.isArray(names) || !names.includes(player.player)) return [];
		const evidence = unitEvidence(team, key);
		if (!evidence?.source_url) return [];
		if (evidence.scope !== "observed_previous_game" && evidence.scope !== "projected") return [];
		if (
			evidence.scope === "observed_previous_game" &&
			(!evidence.observed_date || evidence.observed_date >= feed.slate_date_eastern)
		) {
			return [];
		}
		return [{ key, scope: evidence.scope, date: evidence.observed_date || null, url: evidence.source_url }];
	});
}
