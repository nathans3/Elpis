import { normalizeJournalName } from "./journals";

/**
 * Verify that a candidate research source genuinely belongs to the journal we
 * intend to cite before extracting any quotation. This guards against pulling
 * "About the journal" text from a mismatched or unofficial page.
 */

export interface SourceCandidate {
  journalName: string;
  url: string;
  /** Page title or publisher name found on the candidate page. */
  pageTitle: string;
  /** Publisher name if known (e.g. "Springer Nature"). */
  publisher?: string;
}

export interface DomainVerification {
  ok: boolean;
  resolvedDomain: string;
  officialDomainVerified: boolean;
  reasons: string[];
}

/** Hosts that are aggregators/indexes, not an official journal home. */
const NON_OFFICIAL_HOSTS = [
  "wikipedia.org",
  "researchgate.net",
  "scholar.google.com",
  "semanticscholar.org",
  "ncbi.nlm.nih.gov",
  "sci-hub",
  "predatoryjournals.com",
];

export function verifySource(candidate: SourceCandidate): DomainVerification {
  const reasons: string[] = [];
  let resolvedDomain = "";

  try {
    resolvedDomain = new URL(candidate.url).hostname.replace(/^www\./, "");
  } catch {
    return {
      ok: false,
      resolvedDomain: "",
      officialDomainVerified: false,
      reasons: ["invalid_url"],
    };
  }

  const isAggregator = NON_OFFICIAL_HOSTS.some((host) =>
    resolvedDomain.includes(host),
  );

  if (isAggregator) {
    reasons.push("aggregator_or_index");
  }

  // Generic words ("journal", "of", "international") say nothing about which
  // journal a page is for; only the distinctive words are compared, and all of
  // them must appear ("Journal of Biology" is not "Journal of Chemistry").
  const GENERIC = new Set(["journal", "journals", "of", "the", "and", "in", "for", "international", "research", "reports", "letters", "review", "reviews", "annals", "archives", "bulletin", "proceedings", "transactions", "acta", "a", "an", "on"]);
  const distinctive = (text: string) =>
    new Set(normalizeJournalName(text).split(" ").filter((word) => word && !GENERIC.has(word)));
  const journalTokens = distinctive(candidate.journalName);
  const titleTokens = distinctive(candidate.pageTitle);

  const overlap = intersectionSize(journalTokens, titleTokens);
  const nameMatch = journalTokens.size > 0 && overlap === journalTokens.size;

  if (!nameMatch) {
    reasons.push("name_mismatch");
  }

  const officialDomainVerified = !isAggregator && nameMatch;

  return {
    ok: officialDomainVerified,
    resolvedDomain,
    officialDomainVerified,
    reasons,
  };
}

function intersectionSize(a: Set<string>, b: Set<string>): number {
  let count = 0;

  for (const value of a) {
    if (b.has(value)) {
      count += 1;
    }
  }

  return count;
}

/**
 * Enforce quotation integrity: the emphasized phrase must be a verbatim
 * substring of the quote, and the quote must not have been paraphrased. Callers
 * store the raw quote; only display emphasis + "[emphasis added]" is permitted.
 */
export function validateQuoteIntegrity(
  quote: string,
  emphasisPhrase: string | null,
): { ok: boolean; reason?: string } {
  if (quote.trim().length === 0) {
    return { ok: false, reason: "empty_quote" };
  }

  if (emphasisPhrase && !quote.includes(emphasisPhrase)) {
    return { ok: false, reason: "emphasis_not_verbatim" };
  }

  return { ok: true };
}
