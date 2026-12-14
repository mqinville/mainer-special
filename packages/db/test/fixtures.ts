/** Inline document builders for repo tests (never the real data/ files). */
import type {
	CollectorSnapshot,
	HobbyBriefing,
	MatchupFeed,
	MatchupGame,
	PregameArchive,
	PregameCandidate,
	SettledEntry,
} from "@mainer/core/schemas/derived";

export function candidate(overrides: Partial<PregameCandidate> = {}): PregameCandidate {
	return {
		game_id: "1999020001",
		start_utc: "1999-01-01T00:00:00+00:00",
		away: "MTL",
		home: "TOR",
		team: "MTL",
		player: "Test Skater",
		source_player_id: "9001",
		market: "sog2",
		l10_hits: 7,
		l10_games: 10,
		l5_hits: 4,
		l5_games: 5,
		evidence_tier: "history",
		momentum: "stable",
		opponent_percentile: 61.5,
		...overrides,
	};
}

export function archive(day: string, candidates: PregameCandidate[]): PregameArchive {
	return {
		schema_version: "mainer-pregame-v1",
		slate_date_eastern: day,
		captured_at_utc: `${day}T12:00:00+00:00`,
		data_snapshot_as_of: day,
		method: "test method",
		rules: "First saved pregame snapshot only. Do not retroactively backfill past days.",
		candidates,
	};
}

export function settled(day: string, base: PregameCandidate, overrides: Partial<SettledEntry> = {}): SettledEntry {
	return {
		...base,
		slate_date_eastern: day,
		status: "hit",
		hit: true,
		actual: 3,
		reason: "Final NHL game verified; one player appearance matched by source ID/date/teams",
		...overrides,
	};
}

export function snapshot(asOf: string, generatedAt: string): CollectorSnapshot {
	const release = { release_date: asOf, url: "https://example.test/skaters.csv", sha: "abc", name: "skaters.csv" };
	return {
		schema_version: "mainer-collector-v1",
		season: "2026",
		as_of: asOf,
		audit: {
			generated_at_utc: generatedAt,
			as_of: asOf,
			skater_source: release,
			goalie_source: { ...release, url: "https://example.test/goalies.csv", name: "goalies.csv" },
			skater_rows: 0,
			goalie_rows: 0,
			team_5v5_sources: {
				MTL: { status: "ok", url: "https://example.test/MTL.csv", games: 12, last_date: asOf },
				TOR: { status: "missing", url: "https://example.test/TOR.csv", error: "HTTP Error 404" },
			},
			warnings: [],
		},
		players: [],
		teams: {},
		goalie_rows: [],
	};
}

export function game(id: string, awayLogo: string | null): MatchupGame {
	return {
		game: { id, away: "MTL", home: "TOR", start_utc: "1900-01-01T00:00:00+00:00", game_state: "FUT" },
		data_status: "incomplete",
		last10_form: { away: null, home: null },
		team_logos: { away: awayLogo, home: null },
		away_team: {},
		home_team: {},
		tactical_signals: { away_attacking_home: [], home_attacking_away: [] },
		matchup_assessment: { status: "insufficient_data", lean: null, notes: [] },
		review_interest: { level: "unavailable", label: "Unavailable", reasons: [] },
		player_opportunities: {},
	};
}

export function feed(day: string, generatedAt: string, games: MatchupGame[]): MatchupFeed {
	return {
		schema_version: "mainer-matchups-v1",
		slate_date_eastern: day,
		generated_at_utc: generatedAt,
		data_snapshot_as_of: day,
		team_asset_audit: {},
		slate_shortlist: [],
		games,
		games_upcoming: games.length,
	};
}

export function hobby(day: string, generatedAt: string, games: MatchupGame[]): HobbyBriefing {
	return {
		schema_version: "mainer-hobby-briefing-v1",
		slate_date_eastern: day,
		generated_at_utc: generatedAt,
		quality: {
			schedule: "official_nhl",
			team_form_covered: 0,
			research_matchups_used: 0,
			research_matchups_total: games.length,
			ready_research_matchups: 0,
			lineup_teams: 0,
			coaching_teams: 0,
			missing_optional_evidence_is_not_zero: true,
		},
		briefing: feed(day, generatedAt, games),
	};
}
