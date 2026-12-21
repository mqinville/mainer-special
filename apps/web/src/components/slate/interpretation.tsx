import type { MatchupFeed, MatchupGame, TeamWindow } from "@mainer/core/schemas/derived";
import { Caveat, Disclosure, InterestBadge, Muted } from "#/components/research/primitives";
import { verifiedRate } from "#/lib/research";
import { CoachIntelligence } from "./coaching";

/** Which team leads a metric: its code, "" when level at 2 decimals, null when either side is unverified. */
function leader(game: MatchupGame, key: keyof TeamWindow): string | null {
	const a = verifiedRate(game.away_team?.l10, key);
	const h = verifiedRate(game.home_team?.l10, key);
	if (a === null || h === null) return null;
	if (a.toFixed(2) === h.toFixed(2)) return "";
	return a > h ? game.game.away : game.game.home;
}

export function plainLanguageSentences(game: MatchupGame): string[] {
	const attempts = leader(game, "cf60");
	const unblocked = leader(game, "ff60");
	const expected = leader(game, "xgf60");
	const dangerous = leader(game, "hdf60");
	const sentences: string[] = [];
	if (attempts) {
		sentences.push(
			`${attempts} took more attempts, including blocked shots${
				unblocked === attempts
					? ", and also led in unblocked attempts."
					: unblocked
						? `, but ${unblocked} had more unblocked attempts.`
						: unblocked === ""
							? ", while unblocked attempts were level."
							: "."
			}`,
		);
	} else if (unblocked) {
		sentences.push(
			`${unblocked} had more unblocked attempts${attempts === "" ? " even though total attempts were level." : "."}`,
		);
	} else if (attempts === "") {
		sentences.push(`The teams were level in total shot attempts${unblocked === "" ? " and unblocked attempts." : "."}`);
	} else if (unblocked === "") {
		sentences.push("The teams were level in unblocked attempts.");
	}
	if (expected) {
		sentences.push(
			`${expected} had the higher expected-goal rate, which accounts for both how often and how dangerously a team shoots.${
				dangerous === expected
					? " They also generated more high-danger chances."
					: dangerous
						? ` ${dangerous} generated more high-danger chances.`
						: ""
			}`,
		);
	} else if (dangerous) {
		sentences.push(
			`${dangerous} generated more high-danger chances${expected === "" ? ", though their expected-goal rates were level." : "."}`,
		);
	} else if (expected === "") {
		sentences.push("The teams were level in expected goals created per 60.");
	}
	return sentences;
}

function TeamEvidence({
	att,
	def,
	code,
	opponent,
}: {
	att: TeamWindow | null | undefined;
	def: TeamWindow | null | undefined;
	code: string;
	opponent: string;
}) {
	if (!att || !def) {
		return (
			<Muted>
				{code} versus {opponent}: complete L10 5v5 team profiles unavailable.
			</Muted>
		);
	}
	const lines: string[] = [];
	const aCF = verifiedRate(att, "cf60");
	const dCA = verifiedRate(def, "ca60");
	const aFF = verifiedRate(att, "ff60");
	const dFA = verifiedRate(def, "fa60");
	const ax = verifiedRate(att, "xgf60");
	const dx = verifiedRate(def, "xga60");
	const ah = verifiedRate(att, "hdf60");
	const dh = verifiedRate(def, "hda60");
	if (aCF !== null && dCA !== null) {
		lines.push(
			`Corsi: ${code} generated ${aCF.toFixed(1)} attempts/60; ${opponent} allowed ${dCA.toFixed(1)}/60. Shot-volume environment may influence shooting and blocking opportunities, but neither measure predicts a skater outcome.`,
		);
	}
	if (aFF !== null && dFA !== null) {
		lines.push(
			`Fenwick: ${code} generated ${aFF.toFixed(1)} unblocked attempts/60; ${opponent} conceded ${dFA.toFixed(1)}/60. Compare with Corsi to distinguish all attempts from unblocked volume.`,
		);
	}
	if (ax !== null && dx !== null && ah !== null && dh !== null) {
		lines.push(
			`Chance quality: ${code} xGF/60 ${ax.toFixed(2)} versus ${opponent} xGA/60 ${dx.toFixed(2)}; high-danger chances for/60 ${ah.toFixed(1)} against ${opponent} conceded ${dh.toFixed(1)}. These characterize quality, not goals expected in this specific game.`,
		);
	}
	return (
		<div className="border bg-card p-4 text-sm">
			<strong className="font-semibold">
				{code} attacking {opponent}
			</strong>
			{lines.length ? (
				<ul className="mt-1 list-disc pl-5 leading-relaxed text-foreground/90">
					{lines.map((line) => (
						<li key={line} className="my-1">
							{line}
						</li>
					))}
				</ul>
			) : (
				<Muted>Verified directional tactical metrics unavailable.</Muted>
			)}
		</div>
	);
}

/** Directional 5v5 evidence for both attacking directions, with the metric definitions. */
function TacticalEvidence({ game }: { game: MatchupGame }) {
	const { away, home } = game.game;
	return (
		<div className="grid gap-3">
			<Muted>
				How their observed systems interact · statistical evidence. Observed team tendencies, not confirmed coaching
				instructions. Corsi includes blocked attempts; Fenwick excludes them. MoneyPuck values are 5v5 L10 per 60.
			</Muted>
			<div className="grid gap-3 md:grid-cols-2">
				<TeamEvidence att={game.away_team?.l10} def={game.home_team?.l10} code={away} opponent={home} />
				<TeamEvidence att={game.home_team?.l10} def={game.away_team?.l10} code={home} opponent={away} />
			</div>
			<Muted>
				Potential player impact: attempts generated can support shots; attempts faced may create blocks. Individual
				role, matchups and deployment need separate verified evidence before attributing a causal effect or projecting a
				scoring result.
			</Muted>
		</div>
	);
}

function assessmentHeadline(report: MatchupGame["matchup_assessment"] | undefined): string {
	if (report?.status !== "descriptive_only") return "Insufficient verified team data for a directional assessment";
	return report.lean
		? `Recent 5v5 statistical lean: ${report.lean}`
		: "No clear 5v5 advantage under current screening rules";
}

/**
 * The quick read: descriptive 5v5 verdict and its notes in plain language,
 * review interest with its reasons, pressure signals and tactical evidence.
 */
export function InterpretationSection({
	feed,
	game,
	showCoaching,
}: {
	feed: MatchupFeed;
	game: MatchupGame;
	showCoaching: boolean;
}) {
	const { away, home } = game.game;
	const report = game.matchup_assessment;
	const notes = Array.isArray(report?.notes) ? report.notes : [];
	const signals = [
		...(game.tactical_signals?.away_attacking_home ?? []).map((text) => `${away}: ${text}`),
		...(game.tactical_signals?.home_attacking_away ?? []).map((text) => `${home}: ${text}`),
	];
	const interest = game.review_interest;
	const sentences = plainLanguageSentences(game);
	return (
		<section
			id="matchup-interpretation"
			aria-labelledby="matchup-interpretation-title"
			className="flex flex-col gap-4.5 pt-1 pb-2"
		>
			<p className="text-xs font-semibold tracking-[0.06em] text-muted-foreground uppercase">The quick read</p>
			<h2
				id="matchup-interpretation-title"
				className="max-w-[640px] text-[28px] leading-tight font-bold tracking-tight"
			>
				{assessmentHeadline(report)}
			</h2>
			<div id="protected-interpretation" className="flex flex-col gap-4.5">
				{notes.length ? (
					<ul className="flex flex-col gap-3 text-[15px] leading-normal text-foreground/90">
						{notes.map((note) => (
							<li key={note} className="flex gap-3">
								<span aria-hidden="true" className="mt-2 size-2 shrink-0 bg-brand" />
								<span>{note}</span>
							</li>
						))}
					</ul>
				) : (
					<Muted>No verified comparison notes available.</Muted>
				)}
				{sentences.length ? (
					<p className="text-[15px] leading-relaxed text-soft-foreground">
						<strong className="font-semibold text-foreground">In plain language.</strong> Over their last 10 games at
						5-on-5, per 60 minutes: {sentences.join(" ")}
					</p>
				) : (
					<Muted>A plain-language comparison needs verified 5-on-5 rates for both teams.</Muted>
				)}
				<Caveat>
					{report?.limitations ? `${report.limitations} ` : ""}
					Descriptive historical comparisons, not calibrated probabilities, odds analysis or betting advice.
				</Caveat>
				<div className="flex flex-col gap-2 border-t border-rule pt-4">
					<div className="flex flex-wrap items-center gap-3">
						<span className="text-sm font-semibold">Review interest</span>
						<InterestBadge interest={interest} />
					</div>
					{interest?.reasons?.length ? (
						<ul className="list-disc pl-5 text-sm leading-relaxed text-foreground/90">
							{interest.reasons.map((reason) => (
								<li key={reason}>{reason}</li>
							))}
						</ul>
					) : null}
					<Muted>
						Review priority only. No sportsbook prices, calibrated win probabilities or expected returns are implied.
					</Muted>
				</div>
				{signals.length ? (
					<Disclosure summary="Offense-versus-defense pressure signals">
						<ul className="list-disc pl-5 leading-relaxed">
							{signals.map((signal) => (
								<li key={signal}>{signal}</li>
							))}
						</ul>
					</Disclosure>
				) : (
					<Muted>
						No unusually aligned offense-versus-defense pressure signals. This does not contradict the overall matchup
						assessment.
					</Muted>
				)}
				<Disclosure summary="Statistical evidence, team by team">
					<TacticalEvidence game={game} />
				</Disclosure>
				{showCoaching ? <CoachIntelligence feed={feed} game={game} /> : null}
			</div>
		</section>
	);
}
