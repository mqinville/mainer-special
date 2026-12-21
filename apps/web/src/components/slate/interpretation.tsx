import type { MatchupFeed, MatchupGame, TeamWindow } from "@mainer/core/schemas/derived";
import { Disclosure, InterestBadge, Muted, ResearchSection } from "#/components/research/primitives";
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
		<div className="my-2 rounded-lg border bg-background/40 p-3 text-sm">
			<strong>
				{code} attacking {opponent}
			</strong>
			{lines.length ? (
				<ul className="mt-1 list-disc pl-5">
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

function TacticalAssessment({ game }: { game: MatchupGame }) {
	const { away, home } = game.game;
	const sentences = plainLanguageSentences(game);
	return (
		<div className="mt-3 border-t pt-3">
			<h3 className="text-sm font-semibold">How their observed systems interact · statistical evidence</h3>
			<Muted>
				Observed team tendencies, not confirmed coaching instructions. Corsi includes blocked attempts; Fenwick excludes
				them. MoneyPuck values are 5v5 L10 per 60.
			</Muted>
			{sentences.length ? (
				<p className="mt-2 text-sm">
					<strong>In plain language.</strong> Over their last 10 games at 5-on-5, per 60 minutes: {sentences.join(" ")}
				</p>
			) : (
				<Muted className="mt-2">A plain-language comparison needs verified 5-on-5 rates for both teams.</Muted>
			)}
			<TeamEvidence att={game.away_team?.l10} def={game.home_team?.l10} code={away} opponent={home} />
			<TeamEvidence att={game.home_team?.l10} def={game.away_team?.l10} code={home} opponent={away} />
			<Muted>
				Potential player impact: attempts generated can support shots; attempts faced may create blocks. Individual
				role, matchups and deployment need separate verified evidence before attributing a causal effect or projecting a
				scoring result.
			</Muted>
		</div>
	);
}

/** Section 7: review interest, descriptive 5v5 verdict, notes, limitations and tactical evidence. */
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
	return (
		<ResearchSection id="matchup-interpretation" title="Matchup interpretation · evidence-based, not a bet">
			<div id="protected-interpretation" className="grid gap-3">
				<div className="rounded-lg border bg-background/40 p-3">
					<InterestBadge interest={interest} />
					{interest?.reasons?.length ? (
						<ul className="mt-2 list-disc pl-5 text-sm">
							{interest.reasons.map((reason) => (
								<li key={reason}>{reason}</li>
							))}
						</ul>
					) : null}
					<Muted className="mt-1">
						Review priority only. No sportsbook prices, calibrated win probabilities or expected returns are implied.
					</Muted>
				</div>
				<div className="rounded-lg border bg-background/40 p-3">
					<strong className="text-sm">
						{report?.status === "descriptive_only"
							? report.lean
								? `Recent 5v5 statistical lean: ${report.lean}`
								: "No clear 5v5 advantage under current screening rules"
							: "Insufficient verified team data for a directional assessment"}
					</strong>
					{notes.length ? (
						<ul className="mt-1 list-disc pl-5 text-sm">
							{notes.map((note) => (
								<li key={note} className="my-1">
									{note}
								</li>
							))}
						</ul>
					) : (
						<Muted>No verified comparison notes available.</Muted>
					)}
					{report?.limitations ? <Muted className="mt-1">{report.limitations}</Muted> : null}
					{signals.length ? (
						<Disclosure summary="Offense-versus-defense pressure signals" className="mt-2">
							<ul className="list-disc pl-5">
								{signals.map((signal) => (
									<li key={signal}>{signal}</li>
								))}
							</ul>
						</Disclosure>
					) : null}
					<TacticalAssessment game={game} />
					{showCoaching ? <CoachIntelligence feed={feed} game={game} /> : null}
					<Muted className="mt-3">
						Descriptive historical comparisons, not calibrated probabilities, odds analysis or betting advice.
					</Muted>
				</div>
			</div>
		</ResearchSection>
	);
}
