import { ValueError } from "./errors.ts";

/**
 * Exact reproductions of the Python numeric/formatting semantics the legacy
 * pipeline relies on. JavaScript's Math.round/toFixed differ from Python on
 * exact binary ties (e.g. round(0.0625, 3) == 0.062 in Python), and
 * statistics.mean() is a correctly rounded rational mean, not sum/n.
 */

/** Exact decimal expansion digits of |x| (toFixed is exact per spec for f <= 100). */
function exactDigits(x: number, places: number): { int: string; frac: string } {
	const text = Math.abs(x).toFixed(Math.min(100, places + 80));
	const [int, frac = ""] = text.split(".");
	return { int, frac };
}

/** Python `round(x, n)`: round-half-even on the exact binary value. */
export function pyRound(x: number, n = 0): number {
	if (!Number.isFinite(x) || Math.abs(x) >= 1e21 || Object.is(x, -0)) return x;
	const { int, frac } = exactDigits(x, n);
	let digits = BigInt(int + frac.slice(0, n));
	const rest = frac.slice(n);
	const first = rest.charAt(0);
	const tailNonZero = /[1-9]/.test(rest.slice(1));
	if (first > "5" || (first === "5" && tailNonZero) || (first === "5" && !tailNonZero && digits % 2n === 1n)) {
		digits += 1n;
	}
	const value = Number(digits) / 10 ** n;
	return x < 0 ? -value : value === 0 ? 0 : value;
}

/** Python `f"{x:.nf}"` (keeps the sign of a negative zero, e.g. "-0.00"). */
export function pyFixed(x: number, n: number): string {
	const rounded = pyRound(x, n);
	const negative = rounded < 0 || Object.is(rounded, -0);
	const text = Math.abs(rounded).toFixed(n);
	return negative ? `-${text}` : text;
}

/** Python `f"{x:+.nf}"`. */
export function pySignedFixed(x: number, n: number): string {
	const text = pyFixed(x, n);
	return text.startsWith("-") ? text : `+${text}`;
}

/** Python `f"{x:g}"` for the small, finite values the pipeline formats (percentiles). */
export function pyG(x: number): string {
	if (!Number.isFinite(x)) return String(x);
	if (Number.isInteger(x) && Math.abs(x) < 1e6) return String(x);
	const precise = Number(x.toPrecision(6));
	const exponent = precise === 0 ? 0 : Math.floor(Math.log10(Math.abs(precise)));
	if (exponent < -4 || exponent >= 6) {
		const [mantissa, exp] = precise.toExponential().split("e");
		const e = Number(exp);
		return `${mantissa}e${e < 0 ? "-" : "+"}${String(Math.abs(e)).padStart(2, "0")}`;
	}
	return String(precise);
}

/** Python builtin `sum()` of floats as on the CI interpreter (3.11): left-to-right addition. */
export function pySum(values: readonly number[]): number {
	let total = 0;
	for (const v of values) total += v;
	return total;
}

function toFraction(x: number): [bigint, bigint] {
	if (Number.isInteger(x)) return [BigInt(x), 1n];
	const view = new DataView(new ArrayBuffer(8));
	view.setFloat64(0, x);
	const hi = view.getUint32(0);
	const lo = view.getUint32(4);
	const sign = hi >>> 31 ? -1n : 1n;
	const exponent = (hi >>> 20) & 0x7ff;
	let mantissa = (BigInt(hi & 0xfffff) << 32n) | BigInt(lo);
	let exp: number;
	if (exponent === 0) exp = -1074;
	else {
		mantissa |= 1n << 52n;
		exp = exponent - 1075;
	}
	return exp >= 0 ? [sign * mantissa * (1n << BigInt(exp)), 1n] : [sign * mantissa, 1n << BigInt(-exp)];
}

/** Nearest double to p/q (q > 0), via a 40-significant-digit decimal expansion. */
function fractionToNumber(p: bigint, q: bigint): number {
	const negative = p < 0n;
	let num = negative ? -p : p;
	const whole = num / q;
	num %= q;
	let digits = "";
	for (let i = 0; i < 60; i++) {
		num *= 10n;
		digits += (num / q).toString();
		num %= q;
		if (num === 0n) break;
	}
	const value = Number(`${whole.toString()}.${digits || "0"}`);
	return negative ? -value : value;
}

/** Python `statistics.mean()` over floats/ints: exact rational mean, correctly rounded. */
export function pyMean(values: readonly number[]): number {
	if (!values.length) throw new Error("mean requires at least one data point");
	let p = 0n;
	let q = 1n;
	for (const v of values) {
		const [a, b] = toFraction(v);
		p = p * b + a * q;
		q *= b;
	}
	return fractionToNumber(p, q * BigInt(values.length));
}

type Sortable = string | number | boolean;

/** Lexicographic comparison of Python-style sort-key tuples (strings by code unit). */
export function compareKeys(a: readonly Sortable[], b: readonly Sortable[]): number {
	const n = Math.min(a.length, b.length);
	for (let i = 0; i < n; i++) {
		const x = a[i];
		const y = b[i];
		if (x < y) return -1;
		if (x > y) return 1;
	}
	return a.length - b.length;
}

/** Stable sort by a Python-style key tuple (returns a new array). */
export function sortBy<T>(items: readonly T[], key: (item: T) => readonly Sortable[]): T[] {
	return items
		.map((item, index) => ({ item, index, k: key(item) }))
		.sort((a, b) => compareKeys(a.k, b.k) || a.index - b.index)
		.map((x) => x.item);
}

/** A JSON object (Python `dict`) read from an untyped document. */
export type Json = Record<string, unknown>;

/** Python `isinstance(value, dict)` for parsed JSON. */
export function isObject(value: unknown): value is Json {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Python `str(value)` for the JSON-ish values the parsers stringify (None for null/undefined). */
export function pyStr(value: unknown): string {
	if (value === null || value === undefined) return "None";
	if (typeof value === "boolean") return value ? "True" : "False";
	return String(value);
}

/** Python `repr()` of a str. */
export function pyStrRepr(text: string): string {
	const quote = text.includes("'") && !text.includes('"') ? '"' : "'";
	const body = text.replaceAll("\\", "\\\\").replaceAll("\n", "\\n").replaceAll("\r", "\\r").replaceAll("\t", "\\t");
	return quote + (quote === "'" ? body.replaceAll("'", "\\'") : body) + quote;
}

/** Python `repr()` of a list of str. */
export function pyListRepr(items: readonly string[]): string {
	return `[${items.map(pyStrRepr).join(", ")}]`;
}

/** Python `dict.get(key, fallback)`: own keys only. */
export function pyGet<V, F = undefined>(obj: Readonly<Record<string, V>>, key: string, fallback?: F): V | F {
	return Object.hasOwn(obj, key) ? obj[key] : (fallback as F);
}

/** Python truthiness for JSON-ish values. */
export function truthy(value: unknown): boolean {
	if (value === null || value === undefined || value === false || value === 0 || value === "") return false;
	if (Array.isArray(value)) return value.length > 0;
	if (typeof value === "object") return Object.keys(value as object).length > 0;
	return true;
}

/** Python `isinstance(v, (int, float))` excluding bool, for JSON numbers. */
export function isNumber(value: unknown): value is number {
	return typeof value === "number" && !Number.isNaN(value);
}

/** Python `float(value)` for CSV text; throws like ValueError on junk. */
export function pyFloat(value: unknown): number {
	if (typeof value === "number") return value;
	if (typeof value !== "string")
		throw new TypeError(
			`float() argument must be a string or a real number, not ${value === null ? "NoneType" : typeof value}`,
		);
	const text = value.trim().toLowerCase();
	if (/^[+-]?(inf|infinity)$/.test(text)) return text.startsWith("-") ? -Infinity : Infinity;
	if (/^[+-]?nan$/.test(text)) return Number.NaN;
	if (!/^[+-]?(\d+(_\d+)*\.?(\d+(_\d+)*)?|\.\d+(_\d+)*)([eE][+-]?\d+)?$/.test(text)) {
		throw new ValueError(`could not convert string to float: '${value}'`);
	}
	return Number(text.replaceAll("_", ""));
}
