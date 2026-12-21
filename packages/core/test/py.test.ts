import { describe, expect, test } from "bun:test";
import { pyFixed, pyG, pyMean, pyRound } from "../src/py.ts";
import { easternIso, priorDay, seasonStartYear, slateDay, utcIso } from "../src/time.ts";

describe("Python numeric semantics", () => {
	test("round is half-even on the exact binary value", () => {
		expect(pyRound(0.0625, 3)).toBe(0.062);
		expect(pyRound(22.125, 2)).toBe(22.12);
		expect(pyRound(2.675, 2)).toBe(2.67); // binary value is below the tie
		expect(pyRound(0.5, 0)).toBe(0);
		expect(pyRound(1.5, 0)).toBe(2);
		expect(pyRound(-0.0625, 3)).toBe(-0.062);
		expect(pyRound(66.66666, 1)).toBe(66.7);
	});
	test("fixed and g formatting", () => {
		expect(pyFixed(51.25, 1)).toBe("51.2");
		expect(pyFixed(0.5141 * 100, 1)).toBe("51.4");
		expect(pyG(100)).toBe("100");
		expect(pyG(66.7)).toBe("66.7");
	});
	test("statistics.mean is exact", () => {
		expect(pyMean([0.1, 0.2, 0.3])).toBe(0.2);
		expect(pyMean([1, 2])).toBe(1.5);
	});
});

describe("Eastern slate day", () => {
	test("evening UTC rolls back to the Eastern date", () => {
		expect(slateDay(new Date("2026-11-16T01:00:00Z"))).toBe("2026-11-15");
		expect(slateDay(new Date("2026-11-02T04:30:00Z"))).toBe("2026-11-01"); // EST after DST end
		expect(slateDay(new Date("2026-03-09T04:30:00Z"))).toBe("2026-03-09"); // EDT
	});
	test("Python-compatible isoformat and cutoffs", () => {
		expect(utcIso(new Date("2026-12-13T22:39:48Z"))).toBe("2026-12-13T22:39:48+00:00");
		expect(easternIso(new Date("2026-11-16T01:00:00Z"))).toBe("2026-11-15T20:00:00-05:00");
		expect(priorDay("2027-01-01")).toBe("2026-12-31");
		expect(seasonStartYear("2027-01-17")).toBe(2026);
	});
});
