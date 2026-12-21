/**
 * Python `csv.DictReader` (excel dialect) over UTF-8-with-optional-BOM text.
 * Quoted fields may contain delimiters, doubled quotes and newlines; blank
 * lines are skipped; short rows leave the missing columns `undefined`.
 */
import { ValueError } from "./errors.ts";
import type { CsvRow } from "./schemas/sources.ts";

/** Python's UnicodeDecodeError is a ValueError subclass; handlers catching ValueError catch it. */
export class UnicodeDecodeError extends ValueError {
	override name = "UnicodeDecodeError";
}

/** Python `csv.reader` record splitting (excel dialect, non-strict). */
function parseRecords(text: string): string[][] {
	const records: string[][] = [];
	let record: string[] = [];
	let field = "";
	let quoted = false;
	let afterQuote = false;
	let started = false;
	const endField = () => {
		record.push(field);
		field = "";
		afterQuote = false;
	};
	const endRecord = () => {
		if (started) {
			endField();
			records.push(record);
		} else records.push([]);
		record = [];
		started = false;
	};
	for (let i = 0; i < text.length; i++) {
		const c = text[i];
		if (quoted) {
			if (c === '"') {
				if (text[i + 1] === '"') {
					field += '"';
					i++;
				} else {
					quoted = false;
					afterQuote = true;
				}
			} else field += c;
			continue;
		}
		if (c === ",") {
			started = true;
			endField();
		} else if (c === "\r" || c === "\n") {
			if (c === "\r" && text[i + 1] === "\n") i++;
			endRecord();
		} else if (c === '"' && field === "" && !afterQuote) {
			started = true;
			quoted = true;
		} else {
			started = true;
			field += c;
		}
	}
	// Non-strict csv.reader keeps an unterminated quoted field at EOF instead of raising.
	if (started || field !== "") endRecord();
	return records;
}

/** `list(csv.DictReader(io.StringIO(text)))` plus the header list (null when the input is empty). */
export function parseCsv(text: string): { fieldnames: string[] | null; rows: CsvRow[] } {
	const records = parseRecords(text);
	if (!records.length) return { fieldnames: null, rows: [] };
	const fieldnames = records[0];
	const rows: CsvRow[] = [];
	for (const values of records.slice(1)) {
		if (!values.length) continue;
		const row: CsvRow = {};
		fieldnames.forEach((name, index) => {
			row[name] = values[index];
		});
		rows.push(row);
	}
	return { fieldnames, rows };
}

const decoder = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });

/** Python `read_csv_bytes`: utf-8-sig decode, require headers and at least one row. */
export function readCsvBytes(body: Uint8Array): CsvRow[] {
	let content: string;
	try {
		content = decoder.decode(body);
	} catch {
		throw new UnicodeDecodeError("'utf-8' codec can't decode bytes: invalid UTF-8");
	}
	if (content.charCodeAt(0) === 0xfeff) content = content.slice(1);
	const { fieldnames, rows } = parseCsv(content);
	if (!fieldnames?.length) throw new ValueError("CSV missing headers");
	if (!rows.length) throw new ValueError("CSV empty");
	return rows;
}
