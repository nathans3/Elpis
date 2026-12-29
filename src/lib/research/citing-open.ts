/**
 * Reading a citing paper without Claude: Semantic Scholar publishes, for each
 * citation, the sentences in which the citing paper mentions the cited one
 * ("contexts") and why it cites it ("intents": background, methodology,
 * result). Each sentence is checked word for word against the citing paper's
 * own PDF before it is quoted; the plain-language lines are written from the
 * open metadata only (who, where, how), so nothing is invented.
 */

export interface OpenCitation {
  doi: string;
  pmid: string;
  title: string;
  contexts: string[];
  intents: string[];
  influential: boolean;
}

type Json = Record<string, unknown>;
const str = (value: unknown) => (typeof value === "string" ? value : "");
const list = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);

/** The citations of one paper with their citing sentences (Semantic Scholar's /citations answer). */
export function parseOpenCitations(data: unknown): OpenCitation[] {
  return list((data as Json | null)?.data).map((entry) => {
    const record = (entry ?? {}) as Json;
    const paper = (record.citingPaper as Json | undefined) ?? {};
    const ids = (paper.externalIds as Json | undefined) ?? {};

    return {
      doi: str(ids.DOI).toLowerCase(),
      pmid: str(ids.PubMed),
      title: str(paper.title),
      contexts: list(record.contexts).map(str).map((text) => text.replace(/\s+/g, " ").trim()).filter((text) => text.length >= 40),
      intents: list(record.intents).map(str).filter(Boolean),
      influential: record.isInfluential === true,
    };
  });
}

const normal = (value: string) => value.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

/** The open citation record of one citing work (by DOI, PMID, then title). */
export function findOpenCitation(citations: OpenCitation[], work: { doi: string; pmid: string; title: string }): OpenCitation | undefined {
  const doi = work.doi.toLowerCase();
  const title = normal(work.title);

  return (
    (doi ? citations.find((entry) => entry.doi === doi) : undefined) ??
    (work.pmid ? citations.find((entry) => entry.pmid === work.pmid) : undefined) ??
    (title.length >= 20 ? citations.find((entry) => normal(entry.title) === title) : undefined)
  );
}

/** The citing sentence to quote: the longest one found word for word in the paper's text. */
/** A citing context from its first full sentence ("6a), infection of…" → the next sentence, or nothing). */
export function fromSentenceStart(context: string): string {
  const text = context.trim();

  if (/^[A-Z“"(]/.test(text) && !/^\(?[A-Z]?\d/.test(text)) return text;

  const start = text.search(/[.!?]\s+(?=[A-Z“"])/);

  return start >= 0 ? text.slice(start + 1).trim() : "";
}

export function pickExcerpt(contexts: string[], onPage: (sentence: string) => boolean): string {
  return [...contexts]
    .map(fromSentenceStart)
    .filter((sentence) => sentence.length >= 40 && sentence.length <= 600)
    .sort((a, b) => b.length - a.length)
    .find((sentence) => onPage(sentence)) ?? "";
}

/** How the citing paper uses the work, from Semantic Scholar's intents. */
export function citingUse(intents: string[]): { phrase: string; howUsed: string } {
  if (intents.includes("methodology")) return { phrase: "applied my methods in their own research", howUsed: "methods" };
  if (intents.includes("result")) return { phrase: "compared their results with my findings", howUsed: "results" };

  return { phrase: "built their work on my findings", howUsed: "background" };
}

/** "Researchers at Harvard University" / "Researchers in Japan" / "Researchers". */
export function whoPhrase(prestige: string, institutions: string[], countries: string[]): string {
  const where = prestige || institutions[0] || "";
  const country = countries[0] ?? "";

  // The paper's countries are not tied to its institutions: name one or the other.
  if (where) return `Researchers at ${where}`;
  if (country) return `Researchers in ${country}`;

  return "Researchers";
}

/** The one-line commentary (Table: "Commentary from others working in the field") and the worked-example account. */
export function openReading(input: {
  who: string;
  intents: string[];
  influential: boolean;
  timesCited: number;
  citing: { title: string; journal: string; year: number };
  mine: { title: string };
}): { commentary: string; narrative: string; howUsed: string; relevance: number } {
  const { phrase, howUsed } = citingUse(input.intents);
  const venue = [input.citing.journal, input.citing.year || ""].filter(Boolean).join(", ");
  const commentary = `${input.who} ${phrase}${venue ? ` (${venue})` : ""}`;
  const narrative = `${input.who} ${phrase} in “${input.citing.title.replace(/\.$/, "")}”${venue ? ` (${venue})` : ""}, citing my paper “${input.mine.title.replace(/\.$/, "")}”.`;
  const relevance = Math.min(5, (input.influential ? 2 : 0) + (howUsed === "background" ? 1 : 2) + (input.timesCited >= 3 ? 1 : 0));

  return { commentary, narrative, howUsed, relevance: Math.max(1, relevance) };
}
