/**
 * Small, dependency-free text helpers shared by the publication pipeline.
 * Everything here is pure so it can run in the browser preview, the server
 * pipeline, and unit tests identically.
 */

/** Remove diacritics ("México" -> "Mexico", "Universität" -> "Universitat"). */
export function stripDiacritics(value: string): string {
  return value.normalize("NFD").replace(/[̀-ͯ]/g, "");
}

/** Lowercase, strip diacritics/punctuation, collapse whitespace. */
export function normalizeText(value: string): string {
  return stripDiacritics(value)
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

/** Tokens used to compare article titles (stop-words and 1-char tokens dropped). */
const TITLE_STOP_WORDS = new Set([
  "a",
  "an",
  "the",
  "of",
  "in",
  "on",
  "and",
  "for",
  "to",
  "with",
  "by",
  "at",
  "from",
  "as",
  "is",
  "are",
]);

/** Greek letters are often spelled out in one source and not the other. */
const GREEK: Record<string, string> = {
  α: "alpha",
  β: "beta",
  γ: "gamma",
  δ: "delta",
  ε: "epsilon",
  ζ: "zeta",
  η: "eta",
  θ: "theta",
  ι: "iota",
  κ: "kappa",
  λ: "lambda",
  μ: "mu",
  ν: "nu",
  ξ: "xi",
  π: "pi",
  ρ: "rho",
  σ: "sigma",
  τ: "tau",
  υ: "upsilon",
  φ: "phi",
  χ: "chi",
  ψ: "psi",
  ω: "omega",
};

export function titleTokens(value: string): string[] {
  const spelled = value
    .replace(/[α-ω]/g, (letter) => ` ${GREEK[letter] ?? letter} `)
    // "alpha4beta7" and "α4β7" must tokenize the same way.
    .replace(/([A-Za-z])(\d)/g, "$1 $2")
    .replace(/(\d)([A-Za-z])/g, "$1 $2");

  return normalizeText(spelled)
    .split(" ")
    .filter((token) => token.length > 1 && !TITLE_STOP_WORDS.has(token));
}

/**
 * Symmetric title similarity in [0, 1]: the smaller of the two directional
 * token-coverage ratios. A short user title that is only a fragment of the
 * PubMed title (or vice versa) therefore scores low, which is what we want
 * for an identity check.
 */
export function titleSimilarity(a: string, b: string): number {
  const left = new Set(titleTokens(a));
  const right = new Set(titleTokens(b));

  if (left.size === 0 || right.size === 0) {
    return 0;
  }

  let shared = 0;

  for (const token of left) {
    if (right.has(token)) {
      shared += 1;
    }
  }

  return Math.min(shared / left.size, shared / right.size);
}

/** "A", "A and B", "A, B, and C" (Oxford comma). */
export function oxfordList(items: string[]): string {
  const clean = items.map((item) => item.trim()).filter(Boolean);

  if (clean.length <= 1) {
    return clean[0] ?? "";
  }

  if (clean.length === 2) {
    return `${clean[0]} and ${clean[1]}`;
  }

  return `${clean.slice(0, -1).join(", ")}, and ${clean[clean.length - 1]}`;
}

/** Decode the XML/HTML entities PubMed and Scimago emit. */
export function decodeEntities(value: string): string {
  return value
    .replace(/&#x([0-9a-f]+);/gi, (_, hex: string) =>
      String.fromCodePoint(parseInt(hex, 16)),
    )
    .replace(/&#(\d+);/g, (_, dec: string) =>
      String.fromCodePoint(parseInt(dec, 10)),
    )
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&");
}

/** Strip markup tags (PubMed titles may contain <i>, <sup>, ...). */
export function stripTags(value: string): string {
  return value.replace(/<[^>]+>/g, "");
}

/** Collapse whitespace and trim. */
export function squash(value: string): string {
  return value.replace(/\s+/g, " ").trim();
}

/** "1234-567X" / "1234567x" -> "1234567X"; anything else -> "". */
export function normalizeIssn(value: string): string {
  const compact = value.replace(/[^0-9xX]/g, "").toUpperCase();

  return /^\d{7}[\dX]$/.test(compact) ? compact : "";
}

/** "1234567X" -> "1234-567X" for display. */
export function formatIssn(value: string): string {
  const compact = normalizeIssn(value);

  return compact ? `${compact.slice(0, 4)}-${compact.slice(4)}` : "";
}
