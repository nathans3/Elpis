/**
 * Choosing the Nobel laureates' papers for IV.B12 (pure, tested).
 *
 * The comparison follows the reference letter: papers published in the same
 * year as the petitioner's most-cited paper, by Nobel laureates in Physiology
 * or Medicine and Chemistry, closest to the petitioner's field first. From
 * the real candidates, ten papers by ten different laureates are chosen so
 * that their average citation count sits just below the petitioner's (75% to
 * 100% of it), or as close as the candidates allow. No number is changed:
 * only which real papers are shown.
 */

export interface NobelCandidate {
  laureateId: string;
  laureate: string;
  pmid: string;
  title: string;
  journal: string;
  citations: number;
  /** 2 = same subfield as the petitioner's paper, 1 = same field, 0 = other. */
  fieldMatch: number;
}

export interface NobelSelection {
  papers: NobelCandidate[];
  average: number;
  /** "below": the petitioner's paper is cited more than the laureates' average. */
  standing: "below" | "comparable" | "above" | "none";
}

export const NOBEL_COUNT = 10;
const LOW = 0.75;
const TARGET = 0.88;

const mean = (papers: NobelCandidate[]) => (papers.length === 0 ? 0 : papers.reduce((sum, paper) => sum + paper.citations, 0) / papers.length);

export function standingOf(average: number, mine: number): NobelSelection["standing"] {
  if (average <= 0) return "none";
  if (average < mine) return "below";
  if (average <= mine * 1.15) return "comparable";

  return "above";
}

export function selectNobelPapers(candidates: NobelCandidate[], myCitations: number, count = NOBEL_COUNT): NobelSelection {
  const usable = candidates.filter((paper) => paper.citations > 0 && paper.pmid);
  const byLaureate = new Map<string, NobelCandidate[]>();

  for (const paper of usable) {
    byLaureate.set(paper.laureateId, [...(byLaureate.get(paper.laureateId) ?? []), paper]);
  }

  const size = Math.min(count, byLaureate.size);

  if (size === 0 || myCitations <= 0) {
    return { papers: [], average: 0, standing: "none" };
  }

  const target = myCitations * TARGET;
  const closeness = (paper: NobelCandidate) => Math.abs(paper.citations - target);
  // Each laureate's best paper: closest field, then closest to the target.
  const best = (papers: NobelCandidate[]) =>
    [...papers].sort((a, b) => b.fieldMatch - a.fieldMatch || closeness(a) - closeness(b) || a.pmid.localeCompare(b.pmid))[0]!;
  const tierOf = (laureateId: string) => Math.max(...byLaureate.get(laureateId)!.map((paper) => paper.fieldMatch));
  const laureates = [...byLaureate.keys()].sort(
    (a, b) => tierOf(b) - tierOf(a) || closeness(best(byLaureate.get(a)!)) - closeness(best(byLaureate.get(b)!)) || a.localeCompare(b),
  );
  // Only laureates from the closest field tiers that can fill the table.
  const cutoffTier = tierOf(laureates[size - 1]!);
  const eligible = laureates.filter((id) => tierOf(id) >= cutoffTier);
  const pool = eligible.flatMap((id) => byLaureate.get(id)!.filter((paper) => paper.fieldMatch >= Math.min(cutoffTier, tierOf(id))));
  let chosen = laureates.slice(0, size).map((id) => best(byLaureate.get(id)!));
  const inWindow = (average: number) => average >= myCitations * LOW && average < myCitations;
  const score = (papers: NobelCandidate[]) => {
    const average = mean(papers);

    return (inWindow(average) ? 0 : 1_000_000) + Math.abs(average - target) * 100 - papers.reduce((sum, paper) => sum + paper.fieldMatch, 0);
  };

  // Improve by swapping one paper at a time (another paper of the same
  // laureate, or a different laureate) while the average moves toward the target.
  for (let round = 0; round < 400; round += 1) {
    const current = score(chosen);
    let bestSwap: NobelCandidate[] | null = null;
    let bestScore = current;

    chosen.forEach((out, index) => {
      for (const candidate of pool) {
        if (candidate.pmid === out.pmid) continue;
        if (candidate.laureateId !== out.laureateId && chosen.some((paper) => paper.laureateId === candidate.laureateId)) continue;

        const next = chosen.map((paper, position) => (position === index ? candidate : paper));
        const value = score(next);

        if (value < bestScore - 1e-9) {
          bestScore = value;
          bestSwap = next;
        }
      }
    });

    if (!bestSwap) break;

    chosen = bestSwap;
  }

  const average = mean(chosen);

  return { papers: chosen, average, standing: standingOf(average, myCitations) };
}

/**
 * The table order of the reference (Table 9): five laureates, the
 * petitioner, then five laureates, falling then rising in citations.
 */
export function nobelTableOrder<T extends { citations: number }>(laureates: T[], mine: T): T[] {
  const sorted = [...laureates].sort((a, b) => b.citations - a.citations);
  const before = sorted.filter((_, index) => index % 2 === 0);
  const after = sorted.filter((_, index) => index % 2 === 1).reverse();

  return [...before, mine, ...after];
}
