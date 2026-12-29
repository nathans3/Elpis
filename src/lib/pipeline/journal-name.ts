/**
 * Journal names as a letter should print them.
 *
 * PubMed's Journal/Title is the NLM catalog title in sentence case, often with
 * a leading "The" and a subtitle ("The Journal of neuroscience : the official
 * journal of the Society for Neuroscience"). The letter, Table 1-1, the journal
 * profiles and the ranking lookup need one consistent name per journal:
 * "Journal of Neuroscience".
 */

const SMALL_WORDS = new Set(["a", "an", "and", "as", "at", "by", "for", "from", "in", "into", "of", "on", "or", "the", "to", "via", "with", "und", "de", "la", "le"]);

function titleWord(word: string, index: number): string {
  if (!word) {
    return word;
  }

  // Keep acronyms and mixed-case brand names (PLoS, BMC, eLife, mBio, JAMA).
  if (/[A-Z]/.test(word.slice(1)) || /^[a-z]+[A-Z]/.test(word) || /\d/.test(word)) {
    return word;
  }

  const lower = word.toLowerCase();

  if (index > 0 && SMALL_WORDS.has(lower)) {
    return lower;
  }

  // Hyphenated words: "Cell-cycle" -> "Cell-Cycle".
  return lower
    .split("-")
    .map((part) => (part ? part.charAt(0).toUpperCase() + part.slice(1) : part))
    .join("-");
}

/** "The Journal of neuroscience : the official journal of …" -> "Journal of Neuroscience". */
export function cleanJournalTitle(raw: string): string {
  let name = raw.replace(/\s+/g, " ").trim();

  // Trailing qualifiers first, as they may contain " : " themselves:
  // "Journal of immunology (Baltimore, Md. : 1950)", "Cells (Basel, Switzerland)".
  name = name.replace(/\s*\((?:[^()]*)\)\s*$/, "").trim();
  // Subtitle after " : " (NLM) or " - " is a description, not the name.
  name = name.split(/\s+:\s+/)[0]!.trim();
  // A qualifier cut off by the subtitle split: "Journal of immunology (Baltimore, Md."
  name = name.replace(/\s*\([^()]*$/, "").trim();
  name = name.replace(/^the\s+/i, "");
  name = name.replace(/\.$/, "");

  return name
    .split(" ")
    .map((word, index) => BRAND_CASE[word.toLowerCase()] ?? titleWord(word, index))
    .join(" ");
}

/** Brand spellings NLM's sentence case loses. */
const BRAND_CASE: Record<string, string> = { plos: "PLoS", pnas: "PNAS", embo: "EMBO", faseb: "FASEB", bmj: "BMJ", ieee: "IEEE" };

/** The name the letter uses for a PubMed record's journal. */
export function journalDisplayName(article: { journalTitle: string; isoAbbreviation?: string }): string {
  const cleaned = cleanJournalTitle(article.journalTitle);

  return cleaned || article.isoAbbreviation?.trim() || article.journalTitle.trim();
}
