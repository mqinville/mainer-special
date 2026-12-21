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

/** Whether `day` is a real ISO calendar date (YYYY-MM-DD), as Python's date.fromisoformat accepts. */
export function isIsoDay(day: unknown): day is string {
	if (typeof day !== "string" || !ISO_DAY.test(day)) return false;
	const [y, m, d] = day.split("-").map(Number);
	const probe = new Date(Date.UTC(y, m - 1, d));
	return probe.getUTCFullYear() === y && probe.getUTCMonth() === m - 1 && probe.getUTCDate() === d;
}

/** Validates an ISO calendar date (YYYY-MM-DD), throwing like Python's date.fromisoformat. */
export function assertIsoDay(day: unknown): string {
	if (!isIsoDay(day)) throw new ValueError(`Invalid isoformat string: ${JSON.stringify(day)}`);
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

/** NHL 8-digit season id for a start year, e.g. 2026 -> "20262027". */
export function seasonId(startYear: number): string {
	return `${startYear}${startYear + 1}`;
}

/** A parsed Python `datetime.fromisoformat` value: epoch ms (wall time as UTC when naive). */
export interface PyDatetime {
	ms: number;
	aware: boolean;
}

const ISO_DATETIME =
	/^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2})(?::?(\d{2})(?::?(\d{2})(?:[.,](\d{1,6}))?)?)?)?(Z|[+-]\d{2}(?::?\d{2}(?::?\d{2}(?:\.\d{1,6})?)?)?)?$/;

/** Python 3.11 `datetime.fromisoformat` for the formats the pipeline meets; throws ValueError like Python. */
export function pyFromIsoformat(value: unknown): PyDatetime {
	if (typeof value !== "string") {
		throw new TypeError(`fromisoformat: argument must be str`);
	}
	const m = ISO_DATETIME.exec(value);
	const invalid = () => new ValueError(`Invalid isoformat string: '${value}'`);
	if (!m) throw invalid();
	const [y, mo, d, h = "0", mi = "0", s = "0", frac = "", zone] = m.slice(1);
	const wall = Date.UTC(+y, +mo - 1, +d, +h, +mi, +s, Number(frac.padEnd(6, "0").slice(0, 3)));
	const probe = new Date(wall);
	if (
		probe.getUTCFullYear() !== +y ||
		probe.getUTCMonth() !== +mo - 1 ||
		probe.getUTCDate() !== +d ||
		+h > 23 ||
		+mi > 59 ||
		+s > 59
	) {
		throw invalid();
	}
	if (zone === undefined) return { ms: wall, aware: false };
	if (zone === "Z") return { ms: wall, aware: true };
	const sign = zone.startsWith("-") ? -1 : 1;
	const digits = zone.slice(1).replaceAll(":", "");
	const offset = (Number(digits.slice(0, 2)) * 60 + Number(digits.slice(2, 4) || "0")) * 60_000;
	return { ms: wall - sign * offset, aware: true };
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
