/**
 * Port of src/momentum.py. Observed opportunity momentum: transparent L5 vs
 * previous-five trends. A descriptive change detector, not a probability model.
 */
import { pyMean, pyRound, pySignedFixed } from "./py.ts";
import type { Momentum, MomentumLevel } from "./schemas/derived.ts";

const THRESHOLDS = { total_toi: 1.5, pp_toi: 0.5, shots: 0.6 } as const;
type MomentumKey = keyof typeof THRESHOLDS;
const LABELS: Record<MomentumLevel, string> = {
	rising: "Rising usage",
	declining: "Declining usage",
	stable: "Stable opportunity",
	mixed: "Mixed signals",
	unavailable: "Insufficient history",
};

/** The parts of a collector player record momentum reads. */
export interface MomentumPlayer {
	recent_games?: ReadonlyArray<{ shots?: unknown }> | null;
}
/** The parts of a deployment usage record momentum reads. */
export interface MomentumUsage {
	toi_recent_change_min?: number | null;
	pp_5v4_recent_change_min?: number | null;
}

export function shotsChange(player: MomentumPlayer): number | null {
	const games = player.recent_games ?? [];
	if (games.length < 10) return null;
	// All ten source appearances belong to the same provider window; no partial
	// trailing games, and no claim that shots represent a particular situation.
	const recent = games.slice(-5);
	const earlier = games.slice(-10, -5);
	const shots: number[] = [];
	for (const g of [...recent, ...earlier]) {
		if (!Number.isInteger(g.shots) || (g.shots as number) < 0) return null;
		shots.push(g.shots as number);
	}
	return pyRound(pyMean(shots.slice(0, 5)) - pyMean(shots.slice(5)), 2);
}

export function classifyMomentum(player: MomentumPlayer, usage: MomentumUsage | null | undefined): Momentum {
	const changes = {
		total_toi: usage?.toi_recent_change_min ?? null,
		pp_toi: usage?.pp_5v4_recent_change_min ?? null,
		shots: shotsChange(player),
	};
	const observed = new Map<MomentumKey, number>();
	for (const key of ["total_toi", "pp_toi", "shots"] as const) {
		const value = changes[key];
		if (typeof value === "number") observed.set(key, pyRound(value, 2));
	}
	const results: string[] = [];
	for (const [key, value] of observed) {
		results.push(value >= THRESHOLDS[key] ? "up" : value <= -THRESHOLDS[key] ? "down" : "flat");
	}
	const up = results.filter((x) => x === "up").length;
	const down = results.filter((x) => x === "down").length;
	let level: MomentumLevel;
	if (results.length < 2) level = "unavailable";
	else if (up >= 2 && down === 0) level = "rising";
	else if (down >= 2 && up === 0) level = "declining";
	else if (up && down) level = "mixed";
	else if (up === 0 && down === 0) level = "stable";
	else level = "mixed";
	const notes: string[] = [];
	const metrics = [
		["total_toi", "Total TOI", "min/game"],
		["pp_toi", "5v4 PP TOI", "min/game"],
		["shots", "Shots on goal", "shots/game"],
	] as const;
	for (const [key, name, unit] of metrics) {
		const delta = observed.get(key);
		if (delta !== undefined) {
			notes.push(`${name}: ${pySignedFixed(delta, 2)} ${unit} (recent five minus previous five)`);
		} else notes.push(`${name}: insufficient verified comparison history`);
	}
	return {
		level,
		label: LABELS[level],
		changes,
		observed_metrics: results.length,
		notes,
		method:
			"Direction thresholds: total TOI ±1.5 min, 5v4 PP TOI ±0.5 min, shots ±0.6/game. Rising/declining requires 2 agreeing indicators and none opposing. Differences are descriptive, not predictions.",
		source_windows:
			"TOI: most recent five team games versus previous five team games, >=3 player appearances in each. Shots: player last five recorded games versus prior five.",
	};
}
