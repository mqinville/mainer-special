/** Name normalization shared by roster/lineup reconciliation (port of daily_readiness.normalized_name). */
import { pyStr } from "./py.ts";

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
