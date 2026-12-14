import { describe, expect, test } from "bun:test";
import { classifyMomentum, shotsChange } from "../src/momentum.ts";

const player = (recent = 3, earlier = 2) => ({
	recent_games: [
		...Array.from({ length: 5 }, () => ({ shots: earlier })),
		...Array.from({ length: 5 }, () => ({ shots: recent })),
	],
});

describe("Momentum", () => {
	test("shot volume recent vs previous five", () => {
		expect(shotsChange(player(4, 2))).toBe(2.0);
		expect(shotsChange({ recent_games: [{ shots: 2 }] })).toBeNull();
	});

	test("rising requires two signals without opposition", () => {
		const info = classifyMomentum(player(4, 2), { toi_recent_change_min: 2.0, pp_5v4_recent_change_min: 0.6 });
		expect(info.level).toBe("rising");
		expect(info.observed_metrics).toBe(3);
		expect(info.changes.shots).toBe(2.0);
	});

	test("declining and stable", () => {
		const falling = classifyMomentum(player(1, 3), { toi_recent_change_min: -2.0, pp_5v4_recent_change_min: -0.6 });
		expect(falling.level).toBe("declining");
		const steady = classifyMomentum(player(3, 3), { toi_recent_change_min: 0.2, pp_5v4_recent_change_min: 0.1 });
		expect(steady.level).toBe("stable");
	});

	test("conflicting and incomplete not false rising", () => {
		const mixed = classifyMomentum(player(5, 2), { toi_recent_change_min: -2.0, pp_5v4_recent_change_min: null });
		expect(mixed.level).toBe("mixed");
		const missing = classifyMomentum({ recent_games: [] }, { toi_recent_change_min: 2.0 });
		expect(missing.level).toBe("unavailable");
		expect(missing.observed_metrics).toBe(1);
	});

	test("missing player records not assumed zero", () => {
		const x = classifyMomentum({ recent_games: [] }, null);
		expect(x.level).toBe("unavailable");
		expect(x.changes.pp_toi).toBeNull();
	});
});
