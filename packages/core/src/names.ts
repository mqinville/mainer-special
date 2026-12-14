/** Name normalization shared by roster/lineup reconciliation (port of daily_readiness.normalized_name). */

/** Python `str(value)` for the JSON-ish values the parsers stringify. */
export function pyStr(value: unknown): string {
	if (value === null || value === undefined) return "None";
	if (typeof value === "boolean") return value ? "True" : "False";
	return String(value);
}

/** Python `str.casefold()` beyond `toLowerCase` for the characters that survive NFKD + combining-mark removal. */
const CASEFOLD: Record<string, string> = { ß: "ss", ẞ: "ss", ς: "σ", ſ: "s", ﬅ: "st", ﬆ: "st" };

/** NFKD, strip combining marks, casefold, collapse every run outside [a-z0-9] to one space, trim. */
export function normalizedName(value: unknown): string {
	const folded = pyStr(value)
		.normalize("NFKD")
		.replace(/\p{Mn}/gu, "")
		.toLowerCase()
		.replace(/[ßẞςſﬅﬆ]/g, (c) => CASEFOLD[c] ?? c);
	return folded.replace(/[^a-z0-9]+/g, " ").trim();
}
