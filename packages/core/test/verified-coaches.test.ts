import { describe, expect, test } from "bun:test";
import { coachForTeam, coachingForSlate, enrichCoaching } from "../src/verified-coaches.ts";

// Expected values were produced by the legacy src/verified_coaches.py on the same library.

const profile = {
	name: "N",
	style: "S",
	commentary: "C",
	implication: "I",
	source_title: "T",
	url: "https://x",
};
const library = {
	reviewed_on: "2026-11-10",
	source_policy: "policy",
	teams: {
		LAK: profile,
		BOS: { ...profile, reviewed_on: "2026-11-15" },
		TOR: { ...profile, url: "http://x" },
		MTL: { ...profile, source_published_on: "2026-11-12" },
		NYR: { ...profile, name: "  " },
	},
};

describe("VerifiedCoaches", () => {
	test("accepts only date-current, fully sourced, https team reviews", () => {
		expect(coachForTeam("LAK", "2026-11-17", library)).toEqual({
			...profile,
			reviewed_on: "2026-11-10",
			review_age_days: 7,
		});
		expect(coachForTeam("BOS", "2026-11-17", library)?.review_age_days).toBe(2);
		expect(coachForTeam("LAK", "2026-11-18", library)).toBeNull(); // older than seven days
		expect(coachForTeam("LAK", "2026-11-09", library)).toBeNull(); // reviewed after the slate
		expect(coachForTeam("TOR", "2026-11-17", library)).toBeNull(); // not https
		expect(coachForTeam("MTL", "2026-11-11", library)).toBeNull(); // source newer than review
		expect(coachForTeam("NYR", "2026-11-11", library)).toBeNull(); // blank mandatory field
		expect(coachForTeam("XXX", "2026-11-11", library)).toBeNull();
	});

	test("mixed review dates are reported per team, never as one slate-wide date", () => {
		const slate = { slate_date_eastern: "2026-11-15", games: [{ game: { away: "LAK", home: "BOS" } }] };
		expect(coachingForSlate(slate, library)).toEqual({
			as_of: "2026-11-15",
			note: "policy",
			teams: {
				LAK: { ...profile, reviewed_on: "2026-11-10", review_age_days: 5 },
				BOS: { ...profile, reviewed_on: "2026-11-15", review_age_days: 0 },
			},
			reviewed_on_by_team: { LAK: "2026-11-10", BOS: "2026-11-15" },
		});
	});

	test("coverage is all-or-nothing unless partial teams are explicitly allowed", () => {
		const slate = { slate_date_eastern: "2026-11-16", games: [{ game: { away: "LAK", home: "TOR" } }] };
		expect(coachingForSlate(slate, library)).toBeNull();
		expect(coachingForSlate(slate, library, undefined, { allowPartial: true })).toEqual({
			as_of: "2026-11-16",
			note: "policy",
			teams: { LAK: { ...profile, reviewed_on: "2026-11-10", review_age_days: 6 } },
			reviewed_on: "2026-11-10",
			review_age_days: 6,
		});
		const mtl = { slate_date_eastern: "2026-11-16", games: [{ game: { away: "LAK", home: "MTL" } }] };
		expect(coachingForSlate(mtl, library)).toBeNull();
	});

	test("enrich attaches profiles to a copy and leaves uncovered slates untouched", () => {
		const slate = { slate_date_eastern: "2026-11-16", games: [{ game: { away: "LAK", home: "TOR" } }] };
		expect(enrichCoaching(slate, library)).toEqual(slate);
		const enriched = enrichCoaching(slate, library, { allowPartial: true });
		expect(Object.keys(enriched.coaching_profiles?.teams ?? {})).toEqual(["LAK"]);
		expect(slate).not.toHaveProperty("coaching_profiles");
		expect(coachingForSlate({ slate_date_eastern: "2026-11-16", games: [] }, library)).toBeNull();
	});
});
