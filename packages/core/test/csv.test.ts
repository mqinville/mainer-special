import { describe, expect, test } from "bun:test";
import { parseCsv, readCsvBytes, UnicodeDecodeError } from "../src/csv.ts";
import { ValueError } from "../src/errors.ts";

const bytes = (text: string) => new TextEncoder().encode(text);

describe("CSV DictReader semantics", () => {
	test("quoted fields keep delimiters, doubled quotes and newlines", () => {
		const { fieldnames, rows } = parseCsv('a,b,c\n"x,1","say ""hi""","line1\nline2"\r\nplain,,end\n');
		expect(fieldnames).toEqual(["a", "b", "c"]);
		expect(rows).toEqual([
			{ a: "x,1", b: 'say "hi"', c: "line1\nline2" },
			{ a: "plain", b: "", c: "end" },
		]);
	});

	test("blank lines are skipped and short rows leave missing columns undefined", () => {
		const { rows } = parseCsv("a,b,c\n\n1,2\n\n3,4,5");
		expect(rows).toHaveLength(2);
		expect(rows[0]).toEqual({ a: "1", b: "2", c: undefined });
		expect("c" in rows[0]).toBe(true);
		expect(rows[1]).toEqual({ a: "3", b: "4", c: "5" });
	});

	test("quote inside an unquoted field is literal", () => {
		expect(parseCsv('a\n5"9\n').rows).toEqual([{ a: '5"9' }]);
	});

	test("unterminated quoted field at EOF is kept, like non-strict csv.reader", () => {
		expect(parseCsv('a,b\n1,"x\n').rows).toEqual([{ a: "1", b: "x\n" }]);
		expect(parseCsv('a,b\n1,"x,y').rows).toEqual([{ a: "1", b: "x,y" }]);
	});

	test("utf-8 BOM is stripped from the first header", () => {
		const rows = readCsvBytes(bytes("\uFEFFDate,Player\n2026-11-14,Demo\n"));
		expect(rows).toEqual([{ Date: "2026-11-14", Player: "Demo" }]);
	});

	test("missing headers, empty tables and invalid UTF-8 are ValueErrors", () => {
		expect(() => readCsvBytes(bytes(""))).toThrow(new ValueError("CSV missing headers"));
		expect(() => readCsvBytes(bytes("a,b\n"))).toThrow(new ValueError("CSV empty"));
		expect(() => readCsvBytes(new Uint8Array([0x61, 0x0a, 0xff]))).toThrow(UnicodeDecodeError);
		expect(new UnicodeDecodeError("x")).toBeInstanceOf(ValueError);
	});
});
