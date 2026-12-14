/**
 * Date-correct coaching research profiles with explicit freshness and
 * provenance (port of src/verified_coaches.py). Reviewed date must be on or
 * before the slate date and at most seven days old; partial coverage is
 * all-or-nothing unless the caller explicitly allows partial teams.
 */

import type { CoachingLibrary, CoachingProfiles, CoachProfile } from "./schemas/derived.ts";
import { assertIsoDay, daysBetween } from "./time.ts";

export const MAX_COACH_REVIEW_AGE_DAYS = 7;

type Json = Record<string, unknown>;
const isObject = (value: unknown): value is Json =>
	typeof value === "object" && value !== null && !Array.isArray(value);

const MANDATORY = ["name", "style", "commentary", "implication", "source_title", "url"] as const;

/**
 * Accept only independently source-reviewed, date-current team evidence. A
 * team's own reviewed_on takes precedence over the library-level date.
 */
export function coachForTeam(
	team: string,
	slateDay: string,
	library: CoachingLibrary | Json,
	maxAge: number = MAX_COACH_REVIEW_AGE_DAYS,
): CoachProfile | null {
	const teams = (library.teams || {}) as Json;
	const record = Object.hasOwn(teams, team) ? teams[team] : undefined;
	if (!isObject(record)) return null;
	const reviewed = Object.hasOwn(record, "reviewed_on") ? record.reviewed_on : library.reviewed_on;
	let age: number;
	try {
		age = daysBetween(assertIsoDay(reviewed), assertIsoDay(slateDay));
	} catch {
		return null;
	}
	if (!(age >= 0 && age <= maxAge)) return null;
	const published = record.source_published_on;
	if (published !== null && published !== undefined) {
		try {
			if (assertIsoDay(published) > (reviewed as string)) return null;
		} catch {
			return null;
		}
	}
	if (!MANDATORY.every((field) => typeof record[field] === "string" && (record[field] as string).trim())) {
		return null;
	}
	if (!(record.url as string).startsWith("https://")) return null;
	// Show the actual per-team research date rather than a slate-wide date
	// that could misrepresent older individual source review.
	return { ...record, reviewed_on: reviewed as string, review_age_days: age } as CoachProfile;
}

interface SlateLike {
	slate_date_eastern?: unknown;
	games?: unknown;
}

/** Coaching profiles for every slate club (or only the dated ones when `allowPartial`), else null. */
export function coachingForSlate(
	slate: SlateLike,
	library: CoachingLibrary | Json,
	maxAge: number = MAX_COACH_REVIEW_AGE_DAYS,
	{ allowPartial = false }: { allowPartial?: boolean } = {},
): CoachingProfiles | null {
	const day = slate.slate_date_eastern;
	const teams = new Set<string>();
	try {
		assertIsoDay(day);
		for (const game of (slate.games ?? []) as Json[]) {
			const info = game.game as Json;
			for (const side of ["away", "home"]) {
				if (!Object.hasOwn(info, side)) throw new TypeError(side);
				teams.add(info[side] as string);
			}
		}
	} catch {
		return null;
	}
	if (!teams.size) return null;
	let selected: [string, CoachProfile | null][] = [...teams].map((team) => [
		team,
		coachForTeam(team, day as string, library, maxAge),
	]);
	if (allowPartial) selected = selected.filter(([, profile]) => profile !== null);
	if (!selected.length || selected.some(([, profile]) => profile === null)) return null;
	const profiles = Object.fromEntries(selected) as Record<string, CoachProfile>;
	const reviewedDates = new Set(Object.values(profiles).map((profile) => profile.reviewed_on));
	const result: CoachingProfiles = {
		as_of: day as string,
		note: Object.hasOwn(library, "source_policy") ? (library.source_policy as string) : "",
		teams: profiles,
	};
	// Legacy fields represent a single common review date only; do not
	// mislabel a mixed-date slate with a single date.
	if (reviewedDates.size === 1) {
		result.reviewed_on = [...reviewedDates][0];
		result.review_age_days = Object.values(profiles)[0].review_age_days;
	} else {
		result.reviewed_on_by_team = Object.fromEntries(
			Object.entries(profiles).map(([team, profile]) => [team, profile.reviewed_on]),
		);
	}
	return result;
}

/** Copy of `slate` with `coaching_profiles` attached when the library covers it. */
export function enrichCoaching<T extends SlateLike>(
	slate: T,
	library: CoachingLibrary | Json,
	{ allowPartial = false }: { allowPartial?: boolean } = {},
): T & { coaching_profiles?: CoachingProfiles } {
	const result: T & { coaching_profiles?: CoachingProfiles } = { ...slate };
	const profiles = coachingForSlate(result, library, MAX_COACH_REVIEW_AGE_DAYS, { allowPartial });
	if (profiles) result.coaching_profiles = profiles;
	return result;
}
