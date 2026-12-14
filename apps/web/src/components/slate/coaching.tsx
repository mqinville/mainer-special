import type { CoachProfile, MatchupFeed, MatchupGame } from "@mainer/core/schemas/derived";
import { ExternalLink, Muted } from "#/components/research/primitives";
import { verifiedRate } from "#/lib/research";

function CoachStatus({ children }: { children: React.ReactNode }) {
	return <div className="mt-3 border-l-4 border-amber-400 bg-amber-950/30 px-3 py-2.5 text-xs">{children}</div>;
}

function CoachCard({
	code,
	profile,
	reviewedOn,
}: {
	code: string;
	profile: CoachProfile | undefined;
	reviewedOn?: string;
}) {
	if (!profile) return <CoachStatus>{code} coaching profile unavailable.</CoachStatus>;
	return (
		<div className="rounded-lg border bg-background/40 p-3 text-xs">
			<h4 className="text-sm font-semibold">
				{code} · {profile.name}
			</h4>
			<p className="mt-1 font-semibold text-sky-300">{profile.style}</p>
			<p className="mt-2">{profile.commentary}</p>
			<p className="mt-2">
				<strong>What to test in the numbers:</strong> {profile.implication}
			</p>
			<p className="mt-2 text-muted-foreground">
				Source: <ExternalLink href={profile.url}>{profile.source_title}</ExternalLink> · Reviewed{" "}
				{profile.reviewed_on || reviewedOn || "date unavailable"}
			</p>
		</div>
	);
}

/** Sourced coaching systems; never carried forward from an older slate. */
export function CoachIntelligence({ feed, game }: { feed: MatchupFeed; game: MatchupGame }) {
	const sources = feed.coaching_profiles;
	if (!sources || sources.as_of !== feed.slate_date_eastern) {
		return (
			<CoachStatus>
				<strong>Coaching intelligence requires a source-matched slate.</strong> Verified coach and system profiles were
				not captured for this slate. No older team identity or system is carried forward.
			</CoachStatus>
		);
	}
	const { away, home } = game.game;
	const A = sources.teams?.[away];
	const H = sources.teams?.[home];
	if (!A && !H) return <CoachStatus>Coaching profiles lack verified sources for this matchup.</CoachStatus>;
	const awayL10 = game.away_team?.l10;
	const homeL10 = game.home_team?.l10;
	const aCF = verifiedRate(awayL10, "cf60");
	const hCA = verifiedRate(homeL10, "ca60");
	const hCF = verifiedRate(homeL10, "cf60");
	const aCA = verifiedRate(awayL10, "ca60");
	const aHD = verifiedRate(awayL10, "hdf60");
	const hHA = verifiedRate(homeL10, "hda60");
	const hHD = verifiedRate(homeL10, "hdf60");
	const aHA = verifiedRate(awayL10, "hda60");
	const comparisons: string[] = [];
	if (aCF !== null && hCA !== null)
		comparisons.push(`${away} generates ${aCF.toFixed(1)} Corsi attempts/60; ${home} concedes ${hCA.toFixed(1)}/60`);
	if (hCF !== null && aCA !== null)
		comparisons.push(`${home} generates ${hCF.toFixed(1)} Corsi attempts/60; ${away} concedes ${aCA.toFixed(1)}/60`);
	if (aHD !== null && hHA !== null)
		comparisons.push(`${away} creates ${aHD.toFixed(1)} high-danger chances/60; ${home} allows ${hHA.toFixed(1)}/60`);
	if (hHD !== null && aHA !== null)
		comparisons.push(`${home} creates ${hHD.toFixed(1)} high-danger chances/60; ${away} allows ${aHA.toFixed(1)}/60`);
	return (
		<div className="mt-3 rounded-lg border bg-background/40 p-3 text-sm">
			<h3 className="font-semibold">Coaching systems · sourced matchup intelligence</h3>
			<Muted>
				Coach research last source-reviewed {sources.reviewed_on || sources.as_of} · Slate {sources.as_of}. Published
				priorities are not proof of a current game plan, unchanged coach assignment or player deployment.
			</Muted>
			<div className="my-2 grid gap-2 md:grid-cols-2">
				<CoachCard code={away} profile={A} reviewedOn={sources.reviewed_on} />
				<CoachCard code={home} profile={H} reviewedOn={sources.reviewed_on} />
			</div>
			{A && H ? (
				<div className="rounded-lg border bg-muted/30 p-3 text-xs">
					<strong>System-versus-system assessment</strong>
					<p className="mt-1">
						{away} aims to {A.style.toLowerCase()}; {home} emphasizes {H.style.toLowerCase()}. Those priorities can
						create different zones of shot volume and chance quality. Recent 5v5 evidence:
					</p>
					{comparisons.length ? (
						<ul className="mt-1 list-disc pl-5">
							{comparisons.map((line) => (
								<li key={line}>{line}</li>
							))}
						</ul>
					) : (
						<p className="text-muted-foreground">Comparable verified 5v5 rates are unavailable.</p>
					)}
					<Muted className="mt-1">
						Research implication: pressure may favour shot attempts or defending blocks; only verified role/TOI and the
						measured Corsi/Fenwick/xG splits can support individual opportunity research. No implied scoring
						probabilities.
					</Muted>
				</div>
			) : null}
		</div>
	);
}
