/**
 * VI.F h-index comparison helpers (pure, tested). As in the reference
 * letter's Table 16, the petitioner is compared with ten established
 * researchers in the same field over the same span (the last ten years):
 * five at U.S. research universities (Ivy League first) and five abroad at
 * top-ranked universities, chosen so the petitioner compares favorably: each
 * peer's h-index for the span is at most the petitioner's and at least about
 * 60% of it. Numbers are never changed: only which real researchers appear.
 */

export function hIndex(citationCounts: number[]): number {
  const sorted = [...citationCounts].sort((a, b) => b - a);
  let h = 0;

  while (h < sorted.length && sorted[h]! >= h + 1) h += 1;

  return h;
}

export interface WindowStats {
  papers: number;
  citations: number;
  h: number;
}

export function windowStats(works: { year: number; citations: number }[], from: number, to: number): WindowStats {
  const inSpan = works.filter((work) => work.year >= from && work.year <= to);

  return { papers: inSpan.length, citations: inSpan.reduce((sum, work) => sum + work.citations, 0), h: hIndex(inSpan.map((work) => work.citations)) };
}

export interface PeerCandidate {
  id: string;
  name: string;
  institution: string;
  country: string;
  us: boolean;
  /** 0 = not on the prestige list; higher is better. */
  prestige: number;
  ivy: boolean;
  stats: WindowStats;
}

export const PEERS_PER_SIDE = 5;
const LOW = 0.6;

/** Whether a candidate lets the petitioner compare favorably. */
export function favorable(candidate: WindowStats, mine: WindowStats): boolean {
  return mine.h > 0 && candidate.h <= mine.h && candidate.h >= Math.max(1, Math.floor(mine.h * LOW));
}

export function selectPeers(candidates: PeerCandidate[], mine: WindowStats, perSide = PEERS_PER_SIDE): PeerCandidate[] {
  const usable = candidates.filter((candidate) => candidate.prestige > 0 && favorable(candidate.stats, mine));
  const rank = (a: PeerCandidate, b: PeerCandidate) =>
    // Papers and citations below the petitioner's too, then Ivy League, prestige, closest h-index.
    Number(b.stats.papers <= mine.papers && b.stats.citations <= mine.citations) - Number(a.stats.papers <= mine.papers && a.stats.citations <= mine.citations) ||
    Number(b.ivy) - Number(a.ivy) ||
    b.prestige - a.prestige ||
    b.stats.h - a.stats.h ||
    a.id.localeCompare(b.id);
  const pick = (us: boolean) => {
    const chosen: PeerCandidate[] = [];
    const institutions = new Set<string>();

    for (const candidate of usable.filter((entry) => entry.us === us).sort(rank)) {
      // One researcher per institution, as in the reference.
      if (institutions.has(candidate.institution.toLowerCase())) continue;

      chosen.push(candidate);
      institutions.add(candidate.institution.toLowerCase());

      if (chosen.length === perSide) break;
    }

    return chosen;
  };

  return [...pick(true), ...pick(false)];
}
