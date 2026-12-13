/**
 * The one Eastern-time module. Every slate day in the system is an
 * America/Toronto calendar date; never derive a slate day from UTC.
 */

import { ValueError } from "./errors.ts";

export const EASTERN_TZ = "America/Toronto";

const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;

const easternParts = new Intl.DateTimeFormat("en-CA", {
	timeZone: EASTERN_TZ,
	year: "numeric",
	month: "2-digit",
	day: "2-digit",
	hour: "2-digit",
	minute: "2-digit",
	second: "2-digit",
	hourCycle: "h23",
});

function parts(instant: Date): Record<string, string> {
	const out: Record<string, string> = {};
	for (const part of easternParts.formatToParts(instant)) out[part.type] = part.value;
	return out;
}

/** America/Toronto calendar date (YYYY-MM-DD) for an instant. */
export function slateDay(now: Date = new Date()): string {
	const p = parts(now);
	return `${p.year}-${p.month}-${p.day}`;
}

/** Validates an ISO calendar date (YYYY-MM-DD), throwing like Python's date.fromisoformat. */
export function assertIsoDay(day: unknown): string {
	if (typeof day !== "string" || !ISO_DAY.test(day)) {
		throw new ValueError(`Invalid isoformat string: ${JSON.stringify(day)}`);
	}
	const [y, m, d] = day.split("-").map(Number);
	const probe = new Date(Date.UTC(y, m - 1, d));
	if (probe.getUTCFullYear() !== y || probe.getUTCMonth() !== m - 1 || probe.getUTCDate() !== d) {
		throw new ValueError(`Invalid isoformat string: ${JSON.stringify(day)}`);
	}
	return day;
}

/** Whole days from `from` to `to` (to - from), both ISO dates. */
export function daysBetween(from: string, to: string): number {
	const a = Date.parse(`${assertIsoDay(from)}T00:00:00Z`);
	const b = Date.parse(`${assertIsoDay(to)}T00:00:00Z`);
	return Math.round((b - a) / 86_400_000);
}

export function addDays(day: string, delta: number): string {
	const t = Date.parse(`${assertIsoDay(day)}T00:00:00Z`) + delta * 86_400_000;
	return new Date(t).toISOString().slice(0, 10);
}

/** The history cutoff: research for slate day D only uses games dated before D. */
export function priorDay(day: string): string {
	return addDays(day, -1);
}

/** NHL season start year for a slate day (August rollover), e.g. 2027-01-17 -> 2026. */
export function seasonStartYear(day: string): number {
	assertIsoDay(day);
	const year = Number(day.slice(0, 4));
	const month = Number(day.slice(5, 7));
	return month < 8 ? year - 1 : year;
}

/** Offset-aware timestamp parser; a trailing Z is accepted, naive values are rejected. */
export function parseAwareTimestamp(value: unknown, what = "timestamp"): Date {
	if (typeof value !== "string" || !/(Z|[+-]\d{2}:\d{2})$/.test(value)) {
		throw new ValueError(`${what} must be timezone aware: ${JSON.stringify(value)}`);
	}
	const t = Date.parse(value);
	if (Number.isNaN(t)) throw new ValueError(`Invalid ${what}: ${JSON.stringify(value)}`);
	return new Date(t);
}

/** Python `datetime.isoformat()` for an aware UTC instant: `2026-12-13T22:39:48+00:00`. */
export function utcIso(instant: Date): string {
	const ms = instant.getUTCMilliseconds();
	const base = instant.toISOString().slice(0, 19);
	return ms ? `${base}.${String(ms).padStart(3, "0")}000+00:00` : `${base}+00:00`;
}

/** Python `dt.astimezone(EASTERN).isoformat()`: `2026-12-13T19:00:00-05:00`. */
export function easternIso(instant: Date): string {
	const p = parts(instant);
	const wall = Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second);
	const offsetMin = Math.round((wall - Math.floor(instant.getTime() / 1000) * 1000) / 60_000);
	const sign = offsetMin < 0 ? "-" : "+";
	const abs = Math.abs(offsetMin);
	const off = `${sign}${String(Math.floor(abs / 60)).padStart(2, "0")}:${String(abs % 60).padStart(2, "0")}`;
	return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}:${p.second}${off}`;
}
