/**
 * Source-gated observed previous-game lines and PP/PK units from daily.hockey
 * (port of src/observed_lineups.py). The page is NOT an official projected
 * lineup: it reports observed prior-game 5-on-5 combinations and PP/PK usage.
 * Every name is resolved against the NHL roster by jersey number or
 * surname+position; any ambiguous team is left unverified rather than guessed.
 */
import { typedErrorText, ValueError } from "./errors.ts";
import { normalizedName, pyStr } from "./names.ts";
import { truthy } from "./py.ts";
import type { LineupAudit, LineupProfiles, LineupTeam, OfficialRoster } from "./schemas/derived.ts";
import { assertIsoDay, daysBetween } from "./time.ts";

/** Canonical club routes on the observed-lineup provider. */
export const TEAM_SLUGS: Readonly<Record<string, string>> = Object.fromEntries(
	`ANA:anaheim-ducks BOS:boston-bruins BUF:buffalo-sabres CAR:carolina-hurricanes
CBJ:columbus-blue-jackets CGY:calgary-flames CHI:chicago-blackhawks COL:colorado-avalanche
DAL:dallas-stars DET:detroit-red-wings EDM:edmonton-oilers FLA:florida-panthers
LAK:los-angeles-kings MIN:minnesota-wild MTL:montreal-canadiens NJD:new-jersey-devils
NSH:nashville-predators NYI:new-york-islanders NYR:new-york-rangers OTT:ottawa-senators
PHI:philadelphia-flyers PIT:pittsburgh-penguins SEA:seattle-kraken SJS:san-jose-sharks
STL:st-louis-blues TBL:tampa-bay-lightning TOR:toronto-maple-leafs UTA:utah-mammoth
VAN:vancouver-canucks VGK:vegas-golden-knights WPG:winnipeg-jets WSH:washington-capitals`
		.split(/\s+/)
		.map((pair) => pair.split(":", 2) as [string, string]),
);

class IndexError extends Error {
	override name = "IndexError";
}

type Json = Record<string, unknown>;
const isObject = (value: unknown): value is Json =>
	typeof value === "object" && value !== null && !Array.isArray(value);

// ---------------------------------------------------------------- Python str/regex helpers

/** Python `str.isspace()` characters (what `str.strip()` and `str.split()` remove). */
const PY_SPACE = "\\t\\n\\v\\f\\r\\x1c-\\x1f \\x85\\xa0\\u1680\\u2000-\\u200a\\u2028\\u2029\\u202f\\u205f\\u3000";
const PY_STRIP = new RegExp(`^[${PY_SPACE}]+|[${PY_SPACE}]+$`, "g");
const PY_SPLIT = new RegExp(`[${PY_SPACE}]+`);

function pyStrip(text: string): string {
	return text.replace(PY_STRIP, "");
}

function pySplit(text: string): string[] {
	return pyStrip(text).split(PY_SPLIT).filter(Boolean);
}

/** Python `\b` on either side of a word character (Unicode `\w`). */
const WORD = "[\\p{L}\\p{N}_]";
const B_BEFORE = `(?<!${WORD})`;
const B_AFTER = `(?!${WORD})`;

/** Python `s[-n:]` counted in code points rather than UTF-16 units. */
function tailCodePoints(text: string, n: number): string {
	let index = text.length;
	for (let count = 0; count < n && index > 0; count++) {
		const low = text.charCodeAt(index - 1);
		index -= low >= 0xdc00 && low <= 0xdfff && index >= 2 && (text.charCodeAt(index - 2) & 0xfc00) === 0xd800 ? 2 : 1;
	}
	return text.slice(index);
}

// ---------------------------------------------------------------- html.unescape (HTML4 names + apos)

const NAMED_ENTITIES: Record<string, number> = Object.fromEntries(
	`AElig:c6 Aacute:c1 Acirc:c2 Agrave:c0 Alpha:391 Aring:c5 Atilde:c3 Auml:c4 Beta:392 Ccedil:c7 Chi:3a7
Dagger:2021 Delta:394 ETH:d0 Eacute:c9 Ecirc:ca Egrave:c8 Epsilon:395 Eta:397 Euml:cb Gamma:393 Iacute:cd
Icirc:ce Igrave:cc Iota:399 Iuml:cf Kappa:39a Lambda:39b Mu:39c Ntilde:d1 Nu:39d OElig:152 Oacute:d3 Ocirc:d4
Ograve:d2 Omega:3a9 Omicron:39f Oslash:d8 Otilde:d5 Ouml:d6 Phi:3a6 Pi:3a0 Prime:2033 Psi:3a8 Rho:3a1
Scaron:160 Sigma:3a3 THORN:de Tau:3a4 Theta:398 Uacute:da Ucirc:db Ugrave:d9 Upsilon:3a5 Uuml:dc Xi:39e
Yacute:dd Yuml:178 Zeta:396 aacute:e1 acirc:e2 acute:b4 aelig:e6 agrave:e0 alefsym:2135 alpha:3b1 amp:26
and:2227 ang:2220 aring:e5 asymp:2248 atilde:e3 auml:e4 bdquo:201e beta:3b2 brvbar:a6 bull:2022 cap:2229
ccedil:e7 cedil:b8 cent:a2 chi:3c7 circ:2c6 clubs:2663 cong:2245 copy:a9 crarr:21b5 cup:222a curren:a4
dArr:21d3 dagger:2020 darr:2193 deg:b0 delta:3b4 diams:2666 divide:f7 eacute:e9 ecirc:ea egrave:e8 empty:2205
emsp:2003 ensp:2002 epsilon:3b5 equiv:2261 eta:3b7 eth:f0 euml:eb euro:20ac exist:2203 fnof:192 forall:2200
frac12:bd frac14:bc frac34:be frasl:2044 gamma:3b3 ge:2265 gt:3e hArr:21d4 harr:2194 hearts:2665 hellip:2026
iacute:ed icirc:ee iexcl:a1 igrave:ec image:2111 infin:221e int:222b iota:3b9 iquest:bf isin:2208 iuml:ef
kappa:3ba lArr:21d0 lambda:3bb lang:27e8 laquo:ab larr:2190 lceil:2308 ldquo:201c le:2264 lfloor:230a
lowast:2217 loz:25ca lrm:200e lsaquo:2039 lsquo:2018 lt:3c macr:af mdash:2014 micro:b5 middot:b7 minus:2212
mu:3bc nabla:2207 nbsp:a0 ndash:2013 ne:2260 ni:220b not:ac notin:2209 nsub:2284 ntilde:f1 nu:3bd oacute:f3
ocirc:f4 oelig:153 ograve:f2 oline:203e omega:3c9 omicron:3bf oplus:2295 or:2228 ordf:aa ordm:ba oslash:f8
otilde:f5 otimes:2297 ouml:f6 para:b6 part:2202 permil:2030 perp:22a5 phi:3c6 pi:3c0 piv:3d6 plusmn:b1
pound:a3 prime:2032 prod:220f prop:221d psi:3c8 quot:22 rArr:21d2 radic:221a rang:27e9 raquo:bb rarr:2192
rceil:2309 rdquo:201d real:211c reg:ae rfloor:230b rho:3c1 rlm:200f rsaquo:203a rsquo:2019 sbquo:201a
scaron:161 sdot:22c5 sect:a7 shy:ad sigma:3c3 sigmaf:3c2 sim:223c spades:2660 sub:2282 sube:2286 sum:2211
sup:2283 sup1:b9 sup2:b2 sup3:b3 supe:2287 szlig:df tau:3c4 there4:2234 theta:3b8 thetasym:3d1 thinsp:2009
thorn:fe tilde:2dc times:d7 trade:2122 uArr:21d1 uacute:fa uarr:2191 ucirc:fb ugrave:f9 uml:a8 upsih:3d2
upsilon:3c5 uuml:fc weierp:2118 xi:3be yacute:fd yen:a5 yuml:ff zeta:3b6 zwj:200d zwnj:200c apos:27
AMP:26 COPY:a9 GT:3e LT:3c QUOT:22 REG:ae`
		.split(/\s+/)
		.map((pair) => {
			const [name, hex] = pair.split(":");
			return [name, Number.parseInt(hex, 16)];
		}),
);

/** HTML5 names Python also accepts without the trailing semicolon. */
const LEGACY_ENTITIES = new Set(
	`AElig AMP Aacute Acirc Agrave Aring Atilde Auml COPY Ccedil ETH Eacute Ecirc Egrave Euml GT Iacute Icirc
Igrave Iuml LT Ntilde Oacute Ocirc Ograve Oslash Otilde Ouml QUOT REG THORN Uacute Ucirc Ugrave Uuml Yacute
aacute acirc acute aelig agrave amp aring atilde auml brvbar ccedil cedil cent copy curren deg divide eacute
ecirc egrave eth euml frac12 frac14 frac34 gt iacute icirc iexcl igrave iquest iuml laquo lt macr micro middot
nbsp not ntilde oacute ocirc ograve ordf ordm oslash otilde ouml para plusmn pound quot raquo reg sect shy sup1
sup2 sup3 szlig thorn times uacute ucirc ugrave uml uuml yacute yen yuml`.split(/\s+/),
);

/** html._invalid_charrefs: Windows-1252 remapping of C1 references. */
const INVALID_CHARREFS: Record<number, string> = {
	0: "\ufffd",
	13: "\r",
	128: "\u20ac",
	129: "\x81",
	130: "\u201a",
	131: "\u0192",
	132: "\u201e",
	133: "\u2026",
	134: "\u2020",
	135: "\u2021",
	136: "\u02c6",
	137: "\u2030",
	138: "\u0160",
	139: "\u2039",
	140: "\u0152",
	141: "\x8d",
	142: "\u017d",
	143: "\x8f",
	144: "\x90",
	145: "\u2018",
	146: "\u2019",
	147: "\u201c",
	148: "\u201d",
	149: "\u2022",
	150: "\u2013",
	151: "\u2014",
	152: "\u02dc",
	153: "\u2122",
	154: "\u0161",
	155: "\u203a",
	156: "\u0153",
	157: "\x9d",
	158: "\u017e",
	159: "\u0178",
};

function invalidCodepoint(num: number): boolean {
	return (
		(num >= 0x1 && num <= 0x8) ||
		num === 0xb ||
		(num >= 0xe && num <= 0x1f) ||
		(num >= 0x7f && num <= 0x9f) ||
		(num >= 0xfdd0 && num <= 0xfdef) ||
		(num & 0xfffe) === 0xfffe
	);
}

const CHARREF = /&(#[0-9]+;?|#[xX][0-9a-fA-F]+;?|[^\t\n\f <&#;]{1,32};?)/g;

function replaceCharref(_match: string, ref: string): string {
	if (ref.startsWith("#")) {
		const hex = ref[1] === "x" || ref[1] === "X";
		const digits = ref.slice(hex ? 2 : 1).replace(/;$/, "");
		const num = hex ? Number.parseInt(digits, 16) : Number(digits);
		if (num in INVALID_CHARREFS) return INVALID_CHARREFS[num];
		if ((num >= 0xd800 && num <= 0xdfff) || num > 0x10ffff) return "\ufffd";
		if (invalidCodepoint(num)) return "";
		return String.fromCodePoint(num);
	}
	const named = (name: string): number | undefined =>
		name.endsWith(";")
			? Object.hasOwn(NAMED_ENTITIES, name.slice(0, -1))
				? NAMED_ENTITIES[name.slice(0, -1)]
				: undefined
			: LEGACY_ENTITIES.has(name)
				? NAMED_ENTITIES[name]
				: undefined;
	const whole = named(ref);
	if (whole !== undefined) return String.fromCodePoint(whole);
	// Longest legacy (semicolon-free) prefix, as html.unescape does.
	for (let x = ref.length - 1; x > 1; x--) {
		const code = named(ref.slice(0, x));
		if (code !== undefined) return String.fromCodePoint(code) + ref.slice(x);
	}
	return `&${ref}`;
}

/** Python `html.unescape` (named references limited to the HTML 4 set plus `&apos;`). */
export function htmlUnescape(text: string): string {
	return text.includes("&") ? text.replace(CHARREF, replaceCharref) : text;
}

// ---------------------------------------------------------------- html.parser.HTMLParser visible text

// Verbatim ports of html.parser's locatestarttagend_tolerant / tagfind_tolerant (tag names stop at NUL).
const LOCATE_START_TAG_END =
	// biome-ignore lint/suspicious/noControlCharactersInRegex: NUL is part of the stdlib tag-name grammar.
	/<[a-zA-Z][^\t\n\r\f />\x00]*(?:[\s/]*(?:(?<=['"\s/])[^\s/>][^\s/=>]*(?:\s*=+\s*(?:'[^']*'|"[^"]*"|(?!['"])[^>\s]*)\s*)?(?:\s|\/(?!>))*)*)?\s*/y;
// biome-ignore lint/suspicious/noControlCharactersInRegex: NUL is part of the stdlib tag-name grammar.
const TAG_NAME = /[a-zA-Z][^\t\n\r\f />\x00]*/y;
const COMMENT_CLOSE = /--\s*>/g;
const MARKED_SECTION_CLOSE = /]\s*]\s*>/g;
const START_TAG_OPEN = /^<[a-zA-Z]/;
const AMP_SAFE = /[\s;]/;

/** End of a start tag per HTMLParser.check_for_whole_start_tag; -1 = incomplete; `bogus` = junk tag text. */
function wholeStartTag(raw: string, i: number): { end: number; bogus: boolean } {
	LOCATE_START_TAG_END.lastIndex = i;
	const m = LOCATE_START_TAG_END.exec(raw);
	const j = m ? i + m[0].length : i;
	const next = raw.charAt(j);
	if (next === ">") return { end: j + 1, bogus: false };
	if (next === "/") {
		if (raw.startsWith("/>", j)) return { end: j + 2, bogus: false };
		return { end: -1, bogus: false };
	}
	if (next === "") return { end: -1, bogus: false };
	if (/[a-zA-Z=/]/.test(next)) return { end: -1, bogus: false };
	return { end: j > i ? j : i + 1, bogus: true };
}

function searchFrom(pattern: RegExp, raw: string, from: number): RegExpExecArray | null {
	pattern.lastIndex = from;
	return pattern.exec(raw);
}

/**
 * Visible data chunks exactly as `VisibleText(HTMLParser)` with convert_charrefs=True
 * receives them from a single `feed()` (no `close()`): script/style content hidden,
 * entities decoded per text run, and parsing stops at the first incomplete construct.
 */
function visibleChunks(raw: string): string[] {
	const chunks: string[] = [];
	const n = raw.length;
	let cdata: string | null = null;
	let i = 0;
	while (i < n) {
		let j: number;
		if (cdata === null) {
			j = raw.indexOf("<", i);
			if (j < 0) {
				const amp = raw.lastIndexOf("&");
				if (amp >= Math.max(i, n - 34) && !AMP_SAFE.test(raw.slice(amp))) break;
				j = n;
			}
			if (i < j) chunks.push(htmlUnescape(raw.slice(i, j)));
		} else {
			const close = searchFrom(new RegExp(`</\\s*${cdata}\\s*>`, "gi"), raw, i);
			if (!close) break;
			j = close.index; // script/style content is hidden
		}
		i = j;
		if (i === n) break;
		let k: number;
		if (START_TAG_OPEN.test(raw.slice(i, i + 2))) {
			const { end, bogus } = wholeStartTag(raw, i);
			if (end < 0) break;
			if (bogus) {
				if (cdata === null) chunks.push(raw.slice(i, end));
			} else if (!raw.slice(i, end).endsWith("/>")) {
				TAG_NAME.lastIndex = i + 1;
				const tag = (TAG_NAME.exec(raw)?.[0] ?? "").toLowerCase();
				if (tag === "script" || tag === "style") cdata = tag;
			}
			k = end;
		} else if (raw.startsWith("</", i)) {
			const gt = raw.indexOf(">", i + 1);
			if (gt < 0) break;
			const exact = /^<\/\s*([a-zA-Z][-.a-zA-Z0-9:_]*)\s*>/.exec(raw.slice(i, gt + 1));
			if (exact) {
				if (cdata !== null && exact[1].toLowerCase() !== cdata) k = gt + 1;
				else {
					cdata = null;
					k = gt + 1;
				}
			} else if (cdata !== null) {
				k = gt + 1;
			} else {
				TAG_NAME.lastIndex = i + 2;
				const name = TAG_NAME.exec(raw);
				if (name) {
					const close = raw.indexOf(">", name.index + name[0].length);
					k = close + 1;
				} else if (raw.startsWith("</>", i)) {
					k = i + 3;
				} else {
					k = gt + 1; // bogus comment
				}
			}
		} else if (raw.startsWith("<!--", i)) {
			const close = searchFrom(COMMENT_CLOSE, raw, i + 4);
			if (!close) break;
			k = close.index + close[0].length;
		} else if (raw.startsWith("<?", i)) {
			const gt = raw.indexOf(">", i + 2);
			if (gt < 0) break;
			k = gt + 1;
		} else if (raw.startsWith("<!", i)) {
			if (raw.startsWith("<![", i)) {
				const close = searchFrom(MARKED_SECTION_CLOSE, raw, i + 3);
				if (!close) break;
				k = close.index + close[0].length;
			} else {
				const gt = raw.indexOf(">", raw.slice(i, i + 9).toLowerCase() === "<!doctype" ? i + 9 : i + 2);
				if (gt < 0) break;
				k = gt + 1;
			}
		} else if (i + 1 < n) {
			chunks.push("<");
			k = i + 1;
		} else {
			break;
		}
		i = k;
	}
	return chunks;
}

/** Python `text_from_html`: stripped, non-empty visible data chunks joined with single spaces. */
export function textFromHtml(raw: string): string {
	const words: string[] = [];
	for (const chunk of visibleChunks(raw)) {
		const word = pyStrip(chunk);
		if (word) words.push(word);
	}
	return words.join(" ");
}

// ---------------------------------------------------------------- roster resolution

type RosterInput = OfficialRoster | Json;

function localizedPart(value: unknown): string {
	if (isObject(value)) return Object.hasOwn(value, "default") ? pyStr(value.default) : "";
	return pyStr(value);
}

function fullName(player: Json): string {
	const first = player.firstName || {};
	const last = player.lastName || {};
	return pyStrip(`${localizedPart(first)} ${localizedPart(last)}`);
}

function listOf(roster: Json, key: string): Json[] {
	const value = Object.hasOwn(roster, key) ? roster[key] : [];
	return (Array.isArray(value) ? value : []) as Json[];
}

export interface RosterMap {
	jerseys: Record<string, string>;
	surnames: Map<string, string[]>;
	goalies: string[];
}

const surnameKey = (surname: string, position: string) => `${surname}\u0000${position}`;

/** Jersey -> display label, (surname, F/D) -> labels, and roster goalie names. */
export function rosterMap(roster: RosterInput): RosterMap {
	const source = roster as Json;
	const jerseys: Record<string, string> = {};
	const surnames = new Map<string, string[]>();
	const players: [string, string, string, unknown][] = [];
	const entries: [unknown, Json, string, string][] = [];
	if (Array.isArray(source.last_game_skaters) && source.last_game_skaters.length) {
		// Preferred authority for what actually dressed LAST game; active
		// current rosters may omit subsequently injured or reassigned skaters.
		const fullNames = new Map<unknown, string>();
		for (const group of ["forwards", "defensemen"]) {
			for (const p of listOf(source, group)) {
				if (p.id && fullName(p)) fullNames.set(p.id, fullName(p));
			}
		}
		for (const p of source.last_game_skaters as Json[]) {
			const name = fullNames.has(p.playerId) ? fullNames.get(p.playerId) : Object.hasOwn(p, "name") ? p.name : "";
			if (name) {
				const parts = pySplit(String(name));
				if (!parts.length) throw new IndexError("list index out of range");
				entries.push([p.position, p, String(name), parts[parts.length - 1]]);
			}
		}
	} else {
		for (const [position, category] of [
			["F", "forwards"],
			["D", "defensemen"],
		]) {
			for (const item of listOf(source, category)) {
				const last = item.lastName || {};
				entries.push([position, item, fullName(item), localizedPart(last)]);
			}
		}
	}
	for (const [position, item, name, last] of entries) {
		const sweater = item.sweaterNumber;
		if (!name || sweater === null || sweater === undefined || (position !== "F" && position !== "D")) continue;
		const key = pyStr(sweater);
		if (Object.hasOwn(jerseys, key)) {
			throw new ValueError("Duplicate jersey number in official NHL team roster");
		}
		players.push([name, key, normalizedName(last), position]);
	}
	// Two players may share an identical full display name (VAN: Elias
	// Pettersson at forward and defense). Jersey numbers keep them distinct.
	const counts = new Map<string, number>();
	for (const [name] of players) {
		const norm = normalizedName(name);
		counts.set(norm, (counts.get(norm) ?? 0) + 1);
	}
	for (const [name, key, surname, position] of players) {
		const label = (counts.get(normalizedName(name)) ?? 0) > 1 ? `${name} (#${key})` : name;
		jerseys[key] = label;
		const bucket = surnameKey(surname, String(position));
		const labels = surnames.get(bucket) ?? [];
		labels.push(label);
		surnames.set(bucket, labels);
	}
	const goalies = listOf(source, "goalies")
		.map(fullName)
		.filter((name) => name);
	return { jerseys, surnames, goalies };
}

// ---------------------------------------------------------------- observation parsing

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const OBSERVED_DATE = new RegExp(
	`${B_BEFORE}(?:Mon|Tue|Wed|Thu|Fri|Sat|Sun),?\\s+(${MONTHS.join("|")})\\s+(\\p{Nd}{1,2})\\s+(?:at|vs)${B_AFTER}`,
	"gu",
);

/** Python `datetime.strptime(f"{year}-{month}-{day}", "%Y-%b-%d").date()` as an ISO day. */
function strptimeDay(year: number, month: string, day: string): string {
	const text = `${year}-${month}-${day}`;
	if (!/^(3[01]|[12][0-9]|0[1-9]|[1-9])$/.test(day)) {
		throw new ValueError(`time data '${text}' does not match format '%Y-%b-%d'`);
	}
	const m = MONTHS.indexOf(month) + 1;
	const d = Number(day);
	const probe = new Date(Date.UTC(year, m - 1, d));
	if (probe.getUTCMonth() !== m - 1) throw new ValueError("day is out of range for month");
	return `${String(year).padStart(4, "0")}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

/** Date of the last "Day, Mon D at|vs" observation in `prefix`, rolled into the slate's year. */
export function observedDay(prefix: string, slateDate: string): string {
	const matches = [...prefix.matchAll(OBSERVED_DATE)];
	if (!matches.length) throw new ValueError("Last completed game date missing from source");
	const [, month, day] = matches[matches.length - 1];
	const cutoff = assertIsoDay(slateDate);
	const year = Number(cutoff.slice(0, 4));
	let result = strptimeDay(year, month, day);
	// A December previous game is valid for a January slate; other
	// future-looking source rows must not silently roll back one year.
	if (result >= cutoff) {
		if (cutoff.slice(5, 7) === "01" && result.slice(5, 7) === "12") {
			result = strptimeDay(year - 1, month, day);
		} else {
			throw new ValueError("Source's observed game is not prior to slate");
		}
	}
	if (daysBetween(result, cutoff) > 31) {
		throw new ValueError("Source observation too old for previous completed game");
	}
	return result;
}

export type UnitIssues = Record<string, string>;

const PAIRS = /([\p{L}\p{N}_À-ÿ’'.-]+)\s+([LCRD])(?=\s|$)/gu;
const JERSEY = new RegExp(`#\\s*(\\p{Nd}{1,3})${B_AFTER}`, "gu");

/** One team's observed 5v5 lines and PP/PK units, every name verified against the roster. */
export function extractSide(
	fragment: string,
	jerseys: Record<string, string>,
	surnames: Map<string, string[]>,
	goalies: string[],
	observed: string,
	sourceUrl: string,
	{ unitIssues }: { unitIssues?: UnitIssues | null } = {},
): LineupTeam {
	const unitByNumber = (label: string, expected: number): string[] => {
		const match = new RegExp(
			`${B_BEFORE}${label}\\s+(.*?)\\s+\\p{Nd}{1,2}:\\p{Nd}{2}\\s+together at 5-on-5`,
			"su",
		).exec(fragment);
		if (!match) throw new ValueError(`Missing ${label} 5v5 source row`);
		const nums = [...match[1].matchAll(JERSEY)].map((m) => m[1]);
		if (nums.length !== expected || nums.some((n) => !Object.hasOwn(jerseys, n))) {
			throw new ValueError(`${label}: jerseys could not be verified against NHL roster`);
		}
		const names = nums.map((n) => jerseys[n]);
		if (new Set(names).size !== expected) throw new ValueError(`${label}: duplicate player`);
		return names;
	};
	const collectUnit = (label: string, parser: () => string[]): string[] => {
		try {
			return parser();
		} catch (error) {
			if (!(error instanceof ValueError) || !unitIssues) throw error;
			unitIssues[label] = error.message;
			return [];
		}
	};
	const forwards = [1, 2, 3, 4].map((i) => collectUnit(`L${i}`, () => unitByNumber(`L${i}`, 3)));
	const defense = [1, 2, 3].map((i) => collectUnit(`D${i}`, () => unitByNumber(`D${i}`, 2)));

	const specialUnit = (group: "PP" | "PK", index: number, count: number): string[] => {
		const label = `${group}${index}`;
		const suffix = group === "PP" ? "on the power play" : "killing penalties";
		const match = new RegExp(
			`${B_BEFORE}${group}\\s*${index}\\s+(.*?)\\s+\\p{Nd}{1,2}:\\p{Nd}{2}\\s+together\\s+${suffix}`,
			"su",
		).exec(fragment);
		if (!match) throw new ValueError(`${label}: observation row missing`);
		const pairs = [...match[1].matchAll(PAIRS)];
		if (pairs.length !== count) throw new ValueError(`${label}: expected ${count} explicit player/position roles`);
		const names: string[] = [];
		for (const [, surname, position] of pairs) {
			const possible = surnames.get(surnameKey(normalizedName(surname), position === "D" ? "D" : "F")) ?? [];
			if (possible.length !== 1) throw new ValueError(`${label}: unresolved surname/role ${surname}/${position}`);
			names.push(possible[0]);
		}
		if (new Set(names).size !== count) throw new ValueError(`${label}: duplicate personnel`);
		return names;
	};
	const units: string[][] = [];
	for (const [group, count] of [
		["PP", 5],
		["PK", 4],
	] as const) {
		for (const index of [1, 2]) {
			units.push(collectUnit(`${group}${index}`, () => specialUnit(group, index, count)));
		}
	}
	if (![...forwards, ...defense, ...units].some((unit) => unit.length)) {
		throw new ValueError("No independently verified lineup or special-teams unit");
	}
	return {
		forwards,
		defense,
		goalies: goalies.slice(0, 2),
		special_teams: units,
		special_teams_evidence: {
			scope: "observed_previous_game",
			observed_date: observed,
			source_title: "Lines from last game: 5v5, power play and penalty kill",
			source_url: sourceUrl,
			note: "Observed in the previous completed game; not tonight's confirmed units.",
		},
		lineup_evidence: {
			scope: "observed_previous_game",
			observed_date: observed,
			source_url: sourceUrl,
		},
	};
}

export interface LineupGame {
	id: string | number;
	away: string;
	home: string;
}

const LINE_ANCHOR = new RegExp(`${B_BEFORE}LW C RW${B_AFTER}`, "gu");

/** The "Lines from last game" section and its two team anchors, or a structural ValueError. */
function linesSection(html: string): { content: string; anchors: number[] } {
	const text = textFromHtml(html);
	const start = text.indexOf("Lines from last game");
	const end = text.indexOf("Behind the bench", start + 1);
	if (start < 0 || end < 0) throw new ValueError("Game preview missing complete last-game lines section");
	const content = text.slice(start, end);
	const anchors = [...content.matchAll(LINE_ANCHOR)].map((m) => m.index);
	if (anchors.length !== 2) throw new ValueError("Expected exactly two source team lineup sections");
	return { content, anchors };
}

function gameUrl(game: LineupGame, slateDate: string): string {
	return `https://daily.hockey/games/${game.id}/${game.away.toLowerCase()}-at-${game.home.toLowerCase()}-${slateDate}`;
}

/** Both teams of one matchup page; any failure invalidates the whole game. */
export function parseGame(
	html: string,
	game: LineupGame,
	rosters: Record<string, RosterInput>,
	slateDate: string,
): Record<string, LineupTeam> {
	const { content, anchors } = linesSection(html);
	const output: Record<string, LineupTeam> = {};
	[game.away, game.home].forEach((code, i) => {
		const roster = (Object.hasOwn(rosters, code) ? rosters[code] : undefined) as Json | undefined;
		if (!roster || !(Array.isArray(roster.forwards) && roster.forwards.length)) {
			throw new ValueError(`${code}: no independently verified NHL roster`);
		}
		const { jerseys, surnames, goalies } = rosterMap(roster);
		const obs = observedDay(tailCodePoints(content.slice(0, anchors[i]), 100), slateDate);
		const officialPrior = roster.last_game_date;
		if (officialPrior && obs !== officialPrior) {
			throw new ValueError(`${code}: page observation date disagrees with verified NHL last game`);
		}
		const fragment = content.slice(anchors[i], i === 0 ? anchors[i + 1] : content.length);
		output[code] = extractSide(fragment, jerseys, surnames, goalies, obs, gameUrl(game, slateDate));
	});
	return output;
}

/**
 * Retain independently validated team observations if the other side fails.
 * Never infer an incomplete team's lineup from its opponent's evidence;
 * structural page failures still invalidate both teams.
 */
export function parseGamePartial(
	html: string,
	game: LineupGame,
	rosters: Record<string, RosterInput>,
	slateDate: string,
	{ allowPartialUnits = false }: { allowPartialUnits?: boolean } = {},
): [Record<string, LineupTeam>, Record<string, string>] {
	const { content, anchors } = linesSection(html);
	const teams = [game.away, game.home];
	const output: Record<string, LineupTeam> = {};
	const problems: Record<string, string> = {};
	const sourceUrl = gameUrl(game, slateDate);
	teams.forEach((code, index) => {
		try {
			const roster = ((Object.hasOwn(rosters, code) ? rosters[code] : undefined) || {}) as Json;
			if (!(Array.isArray(roster.forwards) && roster.forwards.length)) {
				throw new ValueError("no independently verified NHL roster");
			}
			const { jerseys, surnames, goalies } = rosterMap(roster);
			const observed = observedDay(tailCodePoints(content.slice(0, anchors[index]), 100), slateDate);
			const prior = roster.last_game_date;
			if (allowPartialUnits && !prior) throw new ValueError("Official NHL previous game could not be reconciled");
			if (prior && observed !== prior) throw new ValueError("observed date disagrees with official NHL last game");
			const fragment = content.slice(anchors[index], index === 0 ? anchors[index + 1] : content.length);
			const unitIssues: UnitIssues | null = allowPartialUnits ? {} : null;
			output[code] = extractSide(fragment, jerseys, surnames, goalies, observed, sourceUrl, { unitIssues });
			for (const [unit, problem] of Object.entries(unitIssues ?? {})) problems[`${code}/${unit}`] = problem;
		} catch (error) {
			problems[code] =
				`${error instanceof Error ? error.name : "Error"}: ${(error instanceof Error ? error.message : String(error)).slice(0, 180)}`;
		}
	});
	return [output, problems];
}

const TEAM_LINES_LINK = /From the\s*<a(?![\p{L}\p{N}_])[^>]*href=["'](\/games\/\p{Nd}+\/[^"']+)["'][^>]*>(.*?)<\/a>/isu;
const GAME_WORD = new RegExp(`${B_BEFORE}game\\s+(?=(?:at|vs)${B_AFTER})`, "gu");

/** Use the team Lines page only if its observation is the official prior game. */
export function parseTeamLines(
	html: string,
	roster: RosterInput,
	day: string,
	sourceUrl: string,
): [LineupTeam, UnitIssues] {
	const source = roster as Json;
	const prior = source.last_game_date;
	const gameId = source.last_game_id ? pyStr(source.last_game_id) : "";
	if (!prior || !/^\p{Nd}+$/u.test(gameId) || !truthy(source.last_game_skaters)) {
		throw new ValueError("Official NHL previous game could not be reconciled");
	}
	// Remove server-rendered text boundaries before matching the observation link.
	const cleaned = html.replace(/<!--.*?-->/gs, " ");
	// Bind the source date to its specific linked game, not another date in the page.
	const link = TEAM_LINES_LINK.exec(cleaned);
	if (!link || !link[1].startsWith(`/games/${gameId}/`) || !link[1].endsWith(`-${prior}`)) {
		throw new ValueError("Team Lines observation does not link to official NHL previous game");
	}
	const dateText = textFromHtml(link[2]).replace(GAME_WORD, "");
	if (observedDay(dateText, day) !== prior) {
		throw new ValueError("Team Lines observation date disagrees with official NHL last game");
	}
	const rest = textFromHtml(cleaned.slice(link.index + link[0].length));
	const cut = rest.indexOf("Chemistry web");
	const fragment = cut < 0 ? rest : rest.slice(0, cut);
	const { jerseys, surnames, goalies } = rosterMap(roster);
	const issues: UnitIssues = {};
	const entry = extractSide(fragment, jerseys, surnames, goalies, String(prior), sourceUrl, { unitIssues: issues });
	return [entry, issues];
}

/** Categorize missing observations without inferring skater identities. */
export function sourceIssueType(detail: unknown): LineupAudit["issue_types"][string] {
	const text = pyStr(detail);
	if (text.includes("5v5 source row")) return "missing_observed_5v5_line";
	if (text.includes("observation row missing")) return "special_team_unit_not_observed";
	if (text.includes("expected 4 explicit player/position roles")) return "penalty_kill_skater_count_unverified";
	if (text.includes("expected 5 explicit player/position roles")) return "power_play_skater_count_unverified";
	if (text.includes("unresolved surname/role")) return "official_last_game_player_identity_unresolved";
	if (
		text.includes("observation date") ||
		text.includes("observed game") ||
		text.includes("Last completed game date")
	) {
		return "observation_date_unverified";
	}
	if (text.includes("roster") || text.includes("jersey")) return "official_roster_identity_unverified";
	if (text.includes("complete last-game lines section") || text.includes("two source team")) {
		return "source_page_structure_unavailable";
	}
	return "source_parse_unverified";
}

export interface LineupSlate {
	slate_date_eastern?: string;
	games?: { game: LineupGame }[];
}

/** Observed previous-game lineups for every slate club plus an explicit coverage audit. */
export async function collectLineups(
	slate: LineupSlate,
	rosters: Record<string, RosterInput>,
	getter: (url: string) => Promise<string>,
	{ allowPartialUnits = false }: { allowPartialUnits?: boolean } = {},
): Promise<[LineupProfiles, LineupAudit]> {
	const day = slate.slate_date_eastern ?? "";
	const games = slate.games ?? [];
	const teams: Record<string, LineupTeam> = {};
	const problems: Record<string, string> = {};
	const sourceUrls: string[] = [];
	const disqualified = new Set<string>();
	for (const record of games) {
		const game = record.game;
		const url = gameUrl(game, day);
		try {
			const [items, teamIssues] = parseGamePartial(await getter(url), game, rosters, day, { allowPartialUnits });
			for (const [code, entry] of Object.entries(items)) {
				if (Object.hasOwn(teams, code) || disqualified.has(code)) {
					problems[code] = "duplicate team observation across matchups";
					delete teams[code];
					disqualified.add(code);
				} else {
					teams[code] = entry;
				}
			}
			Object.assign(problems, teamIssues);
			if (Object.keys(items).length) sourceUrls.push(url);
		} catch (error) {
			problems[`${game.away}@${game.home}`] = typedErrorText(error, 250);
		}
	}
	const matchupSourceCount = sourceUrls.length;
	const expected = new Set(games.flatMap((record) => [record.game.away, record.game.home]));
	const fallbackTeams: string[] = [];
	if (allowPartialUnits) {
		// Live matchup pages remove the pregame section. The team page still
		// carries dated observations and is accepted only for the exact prior game.
		const pending = [...expected].filter((code) => !Object.hasOwn(teams, code) && !disqualified.has(code)).sort();
		for (const code of pending) {
			if (!Object.hasOwn(TEAM_SLUGS, code)) continue;
			const url = `https://daily.hockey/teams/${TEAM_SLUGS[code]}/lines`;
			try {
				const roster = Object.hasOwn(rosters, code) ? rosters[code] : {};
				const [entry, issues] = parseTeamLines(await getter(url), roster, day, url);
				teams[code] = entry;
				fallbackTeams.push(code);
				sourceUrls.push(url);
				for (const [unit, problem] of Object.entries(issues)) problems[`${code}/${unit}`] = problem;
			} catch (error) {
				problems[`${code}/team_lines`] = typedErrorText(error, 250);
			}
		}
	}
	const issueTypes: LineupAudit["issue_types"] = {};
	for (const [key, problem] of Object.entries(problems)) issueTypes[key] = sourceIssueType(problem);
	return [
		{
			as_of: day,
			published_date: day,
			status: "observed_previous_game",
			source: {
				title: "Previous-game observed line combinations",
				publisher: "daily.hockey",
				url: sourceUrls[0] ?? "",
			},
			notes:
				"5v5 and special-teams groupings observed in the most recent completed game, not projected or confirmed for the upcoming game. Goalies shown are current NHL roster members, not confirmed starters.",
			teams,
		},
		{
			as_of: day,
			games_covered: matchupSourceCount,
			team_count: Object.keys(teams).length,
			expected_teams: [...expected].sort(),
			team_page_fallback_teams: fallbackTeams,
			verified_teams: Object.keys(teams).sort(),
			missing_teams: [...expected].filter((code) => !Object.hasOwn(teams, code)).sort(),
			issues: problems,
			issue_types: issueTypes,
			source_urls: sourceUrls,
		},
	];
}
