import { continentOf } from "./continents";
import { prestigeOf } from "./prestige";

/**
 * Choose which papers that cite the petitioner's work to present, the way
 * the reference letter's Table 5 does: well-known institutions, strong
 * journals, and as many countries and continents as possible (Europe,
 * Australia, Singapore, Japan, Brazil and all continents count extra),
 * spread over the petitioner's papers. Greedy: each pick is the candidate
 * that adds the most given what is already chosen. Pure and deterministic.
 */

export interface CitingCandidate {
  key: string;
  /** The petitioner's paper it cites. */
  pubRowId: string;
  year: number;
  /** ISO 3166-1 alpha-2 country codes of its authors. */
  countries: string[];
  institutions: string[];
  /** 0..1: the citing journal's standing (e.g. normalised 2-year mean citedness). */
  journalScore: number;
  /** Open-access full text is available (it can be read and filed). */
  hasFullText: boolean;
  isReview?: boolean;
}

export interface ShortlistOptions {
  /** How many to choose (the reference shows 25). */
  size?: number;
  /** Most picks per cited paper (keeps the spread). */
  perPaperMax?: number;
  now?: number;
}

/** Countries the reference strategy values for diversity (besides the US). */
const PRIORITY_COUNTRIES = new Set(["GB", "DE", "FR", "CH", "NL", "SE", "DK", "NO", "FI", "IT", "ES", "BE", "AT", "IE", "AU", "NZ", "SG", "JP", "BR", "KR", "CA", "IL"]);

export function scoreCandidate(candidate: CitingCandidate, chosen: { countries: Set<string>; continents: Set<string>; institutions: Set<string>; perPaper: Map<string, number> }, now = new Date().getFullYear()): number {
  const prestige = prestigeOf(candidate.institutions);
  let score = 0;

  score += prestige ? prestige.tier * 10 + (prestige.ivy ? 4 : 0) : 0;
  score += Math.max(0, Math.min(1, candidate.journalScore)) * 10;
  score += candidate.hasFullText ? 6 : -10;
  score += Math.max(0, 5 - Math.max(0, now - candidate.year)) * 0.6;

  const newCountries = candidate.countries.filter((country) => !chosen.countries.has(country));
  const newContinents = new Set(
    candidate.countries
      .map(continentOf)
      .filter((continent): continent is NonNullable<typeof continent> => Boolean(continent) && !chosen.continents.has(continent!)),
  );

  score += newCountries.length > 0 ? 12 + 2 * Math.min(3, newCountries.length - 1) : 0;
  score += newContinents.size * 18;
  score += newCountries.some((country) => PRIORITY_COUNTRIES.has(country)) ? 5 : 0;

  // The same institution again adds little; papers with few picks so far come first.
  if (candidate.institutions.some((name) => chosen.institutions.has(name.toLowerCase()))) score -= 8;

  score -= (chosen.perPaper.get(candidate.pubRowId) ?? 0) * 3;

  return score;
}

export function shortlistCitations(candidates: CitingCandidate[], options: ShortlistOptions = {}): CitingCandidate[] {
  const size = options.size ?? 25;
  const papers = new Set(candidates.map((candidate) => candidate.pubRowId)).size || 1;
  const perPaperMax = options.perPaperMax ?? Math.max(3, Math.ceil(size / papers) + 2);
  const now = options.now ?? new Date().getFullYear();
  const chosen = { countries: new Set<string>(), continents: new Set<string>(), institutions: new Set<string>(), perPaper: new Map<string, number>() };
  const picked: CitingCandidate[] = [];
  const pool = [...candidates];

  while (picked.length < size && pool.length > 0) {
    let bestIndex = -1;
    let bestScore = Number.NEGATIVE_INFINITY;

    pool.forEach((candidate, index) => {
      if ((chosen.perPaper.get(candidate.pubRowId) ?? 0) >= perPaperMax) return;

      const value = scoreCandidate(candidate, chosen, now);

      // Ties: newer first, then key (deterministic).
      if (value > bestScore || (value === bestScore && bestIndex >= 0 && (candidate.year > pool[bestIndex]!.year || (candidate.year === pool[bestIndex]!.year && candidate.key < pool[bestIndex]!.key)))) {
        bestScore = value;
        bestIndex = index;
      }
    });

    if (bestIndex < 0) break;

    const [next] = pool.splice(bestIndex, 1);
    picked.push(next!);
    next!.countries.forEach((country) => {
      chosen.countries.add(country);
      const continent = continentOf(country);

      if (continent) chosen.continents.add(continent);
    });
    next!.institutions.forEach((name) => chosen.institutions.add(name.toLowerCase()));
    chosen.perPaper.set(next!.pubRowId, (chosen.perPaper.get(next!.pubRowId) ?? 0) + 1);
  }

  return picked;
}

export interface CitationUse {
  key: string;
  /** How many times the citing paper cites the petitioner's paper in its text. */
  timesCited: number;
  /** Sections where it is cited (e.g. "Results", "Discussion"). */
  sections: string[];
  /** 1 (passing mention) .. 5 (central to the paper). */
  relevance: number;
  /** A verified excerpt exists. */
  hasExcerpt: boolean;
}

const SECTION_WEIGHT: [RegExp, number][] = [
  [/result/i, 4],
  [/discussion/i, 4],
  [/method/i, 3],
  [/conclusion/i, 3],
  [/abstract/i, 3],
  [/introduction|background/i, 1],
];

/**
 * The 2–3 worked examples: the papers that cite the petitioner's work most
 * often, in the parts of the paper that matter (results, discussion, methods
 * over a passing mention in the introduction), and most centrally.
 */
export function featuredCitations(uses: CitationUse[], count = 3): CitationUse[] {
  const weight = (use: CitationUse) =>
    Math.min(use.timesCited, 6) * 3 +
    Math.max(0, ...use.sections.map((section) => SECTION_WEIGHT.find(([pattern]) => pattern.test(section))?.[1] ?? 1)) * 2 +
    use.relevance * 4 +
    (use.hasExcerpt ? 3 : -20);

  return [...uses].filter((use) => use.hasExcerpt).sort((a, b) => weight(b) - weight(a) || a.key.localeCompare(b.key)).slice(0, count);
}
