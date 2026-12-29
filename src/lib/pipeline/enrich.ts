import { agencyFullName } from "./agencies";
import type { EvidenceRow } from "@/lib/types";
import { normalizeJournalName } from "@/lib/research/journals";
import { isPmid, normalizePmid } from "@/lib/validation/schemas";
import { extractInstitution } from "./affiliation";
import { canonicalCountryName, resolveCountry } from "./country";
import type { PubmedArticle, PubmedAuthor } from "./pubmed";
import { normalizeText, titleSimilarity } from "./text";
import { sortRows } from "./views";

/**
 * Plan the PubMed enrichment of Tables 1-2 (authors/affiliations) and 1-3
 * (grants). Pure: it receives the current rows and the PubMed records and
 * returns the exact row writes to perform, so it is fully unit-testable.
 *
 * Accuracy rules:
 *  - A PubMed record is used only when its title AND year match the user's
 *    row (identity gate). Otherwise nothing is filled for that publication.
 *  - Each field is filled only when it is stated explicitly by PubMed and,
 *    for countries/institutions, resolved unambiguously. Uncertain fields are
 *    left blank and listed in `needs_input` for the user.
 *  - Rows the user created or edited (source !== "pubmed") are never touched.
 */

export const TITLE_MATCH_THRESHOLD = 0.85;

export type PublicationLookupStatus =
  | "matched"
  | "no_pmid"
  | "invalid_pmid"
  | "not_found"
  | "mismatch"
  | "fetch_failed";

export interface PublicationLookupResult {
  pubRowId: string;
  pmid: string;
  status: PublicationLookupStatus;
  /** Title similarity when a record was found (0..1). */
  similarity?: number;
  pubmedTitle?: string;
  pubmedYears?: string[];
  authorRows?: number;
  grantRows?: number;
  /** Number of generated rows with at least one blank field. */
  needsInputRows?: number;
  /** The petitioner's author position; absent = not found among the authors. */
  clientPosition?: number;
}

export interface RowWrite {
  rowId?: string;
  tableKey: "publication_authors" | "publication_grants";
  values: Record<string, string>;
}

export interface EnrichmentPlan {
  writes: RowWrite[];
  deletes: string[];
  results: PublicationLookupResult[];
  /** ISSNs confirmed by matched PubMed records, keyed by normalized journal name. */
  issnsByJournal: Record<string, string[]>;
}

export interface EnrichmentInput {
  publications: EvidenceRow[];
  authorRows: EvidenceRow[];
  grantRows: EvidenceRow[];
  /** PubMed records by PMID, or null when PubMed could not be reached. */
  articles: Map<string, PubmedArticle> | null;
  /** Petitioner's name, used to mark (not drop) their own author rows. */
  clientName: string;
  /** The petitioner's institutions, to tell apart authors with the same name. */
  clientHints?: string[];
}

/** Titles before a name, and degrees after a comma ("Dr. Maya Chen, PhD"). */
const LEADING_TITLES = /^(?:(?:dr|prof|professor|mr|mrs|ms|mx|miss)\.?\s+)+/i;
const TRAILING_DEGREES = /,\s*(?:ph\.?\s?d|m\.?d|d\.?phil|m\.?sc?|b\.?sc?|m\.?a|m\.?s|mba|mph|rn|jr|sr|ii|iii|iv)\.?(?=\s*(?:,|$))/gi;
/** Degrees that are never names, wherever they appear. */
const DEGREE_TOKENS = /\b(?:ph\.?d|d\.?phil|mba|mph|msc|bsc)\b\.?/gi;

/** {last, firstInitial, tokens} for the petitioner, or null when not usable. */
export function parseClientName(fullName: string): { last: string; first: string; tokens: string[] } | null {
  let raw = (fullName ?? "").trim().replace(LEADING_TITLES, "");

  // Strip trailing degrees repeatedly ("…, MD, PhD").
  for (let pass = 0; pass < 4; pass += 1) {
    const next = raw.replace(TRAILING_DEGREES, "");

    if (next === raw) break;

    raw = next;
  }

  // "Okafor, Maya" → "Maya Okafor".
  const comma = raw.match(/^\s*([^,]+),\s*([^,]+)$/);

  if (comma && !/\d/.test(raw)) {
    raw = `${comma[2]} ${comma[1]}`;
  }

  const cleaned = normalizeText(raw.replace(DEGREE_TOKENS, " "));

  if (!cleaned || cleaned === "the petitioner") {
    return null;
  }

  const tokens = cleaned.split(" ").filter(Boolean);

  // A single word is read as the family name ("Okafor").
  if (tokens.length === 0) {
    return null;
  }

  return { last: tokens[tokens.length - 1]!, first: tokens[0]!.charAt(0), tokens };
}

const compact = (value: string) => normalizeText(value).replace(/[\s-]+/g, "");

/** Jaro-Winkler similarity, 0..1 (typos and transliterations: "Mohamed" / "Mohammed"). */
export function jaroWinkler(a: string, b: string): number {
  if (a === b) return a.length > 0 ? 1 : 0;
  if (!a || !b) return 0;

  const window = Math.max(0, Math.floor(Math.max(a.length, b.length) / 2) - 1);
  const aMatched = new Array<boolean>(a.length).fill(false);
  const bMatched = new Array<boolean>(b.length).fill(false);
  let matches = 0;

  for (let i = 0; i < a.length; i += 1) {
    for (let j = Math.max(0, i - window); j < Math.min(b.length, i + window + 1); j += 1) {
      if (!bMatched[j] && a[i] === b[j]) {
        aMatched[i] = true;
        bMatched[j] = true;
        matches += 1;
        break;
      }
    }
  }

  if (matches === 0) return 0;

  let transpositions = 0;
  let k = 0;

  for (let i = 0; i < a.length; i += 1) {
    if (!aMatched[i]) continue;

    while (!bMatched[k]) k += 1;

    if (a[i] !== b[k]) transpositions += 1;

    k += 1;
  }

  const jaro = (matches / a.length + matches / b.length + (matches - transpositions / 2) / matches) / 3;
  let prefix = 0;

  while (prefix < 4 && a[prefix] === b[prefix]) prefix += 1;

  return jaro + prefix * 0.1 * (1 - jaro);
}

type Client = NonNullable<ReturnType<typeof parseClientName>>;

/** One reading of the petitioner's name: given names and family-name forms. */
interface NameReading {
  given: string[];
  family: string[];
}

/** Given-first ("Maya Adaeze Okafor") and family-first ("Okafor Maya") readings. */
function readings(client: Client): NameReading[] {
  const tokens = client.tokens;
  const result: NameReading[] = [];

  // Given names first; the family name may be the last one or the last two words.
  for (let familyWords = 1; familyWords <= Math.min(2, tokens.length - 1); familyWords += 1) {
    const family = tokens.slice(tokens.length - familyWords);

    result.push({ given: tokens.slice(0, tokens.length - familyWords), family });
  }

  // Family name first.
  result.push({ given: tokens.slice(1), family: [tokens[0]!] });

  return result;
}

/** 0..50: how well the author's surname matches one of the petitioner's family-name forms. */
function surnameScore(author: PubmedAuthor, family: string[]): number {
  const last = compact(author.lastName);
  const parts = normalizeText(author.lastName).split(" ").filter(Boolean);
  const whole = family.join("");

  if (!last) return 0;
  if (last === whole) return 50;
  // Compound surnames: "Okafor-Bello" vs "Okafor", or "García" vs "García López".
  if (parts.length > 1 && parts.some((part) => family.includes(part))) return 40;
  if (family.length > 1 && family.includes(last)) return 40;
  if (jaroWinkler(last, whole) >= 0.92) return 30;
  // Transliterations and longer typos ("Shekhar" / "Sekhar", "Mohammadi" / "Muhammadi").
  if (jaroWinkler(last, whole) >= 0.86) return 22;

  return 0;
}

/** 0..1: how close the author's whole name is to the petitioner's, in either order. */
function wholeNameSimilarity(author: PubmedAuthor, client: Client): number {
  const name = [normalizeText(author.foreName), normalizeText(author.lastName)].filter(Boolean);
  const mine = client.tokens.join("");
  const forward = compact(name.join(" "));
  const reversed = compact([...name].reverse().join(" "));
  const surname = compact(author.lastName);
  const byToken = surname ? Math.max(...client.tokens.map((token) => jaroWinkler(surname, token))) : 0;

  return Math.max(jaroWinkler(forward, mine), jaroWinkler(reversed, mine), byToken * 0.95);
}

/** Below this whole-name similarity, an author is not offered at all. */
const FUZZY_FLOOR = 0.8;

/** 0..30: how well the author's given name or initials match the petitioner's given names. */
function givenScore(author: PubmedAuthor, given: string[]): number {
  if (given.length === 0) return 0;

  const fore = normalizeText(author.foreName).split(" ").filter(Boolean);
  const fullFore = fore.filter((word) => word.length > 1);
  const initials = (author.initials || fore.map((word) => word.charAt(0)).join("")).toLowerCase().replace(/[^a-z]/g, "");
  const clientInitials = given.map((word) => word.charAt(0)).join("");

  // The petitioner typed initials only ("M. A. Okafor"): they must agree
  // with the author's given names, in order.
  if (fullFore.length > 0 && given.every((word) => word.length === 1)) {
    const foreInitials = fore.map((word) => word.charAt(0)).join("");

    return foreInitials.startsWith(clientInitials) ? 25 : foreInitials.charAt(0) === clientInitials.charAt(0) ? 15 : 0;
  }

  // A spelled-out given name settles it either way.
  if (fullFore.length > 0) {
    // Hyphens and spaces vary ("Zheng-Li" / "Zhengli", "Mary Ann" / "Maryann").
    const joinedFore = compact(author.foreName);
    if (fullFore[0] === given[0] || joinedFore === given.join("") || joinedFore === given[0]) return 30;
    if (jaroWinkler(fullFore[0]!, given[0]!) >= 0.9) return 24;
    // Goes by a middle name ("A. Maya Okafor" listed as "Maya").
    if (given.slice(1).includes(fullFore[0]!)) return 15;

    return 0;
  }

  if (!initials) return 0;
  if (initials === clientInitials) return 25;
  if (initials.charAt(0) === clientInitials.charAt(0) && (clientInitials.startsWith(initials) || initials.startsWith(clientInitials))) return 20;
  if (initials.charAt(0) === clientInitials.charAt(0)) return 15;
  // First initial missing: listed by the middle name's initial.
  if (clientInitials.length > 1 && initials.charAt(0) === clientInitials.charAt(1)) return 10;

  return 0;
}

/** True when an author's affiliation names one of the petitioner's institutions. */
function affiliationMatches(author: PubmedAuthor, hints: string[]): boolean {
  if (hints.length === 0 || author.affiliations.length === 0) {
    return false;
  }

  const text = normalizeText(author.affiliations.join(" "));

  return hints.some((hint) => {
    const words = normalizeText(hint)
      .split(" ")
      .filter((word) => word.length > 3 && !["university", "institute", "department", "school", "college", "hospital", "center", "centre"].includes(word));

    return words.length > 0 && words.every((word) => text.includes(word));
  });
}

/**
 * 0..95: how likely an author is the petitioner. Surname (up to 50) and given
 * name or initials (up to 30) under the best reading of the petitioner's name,
 * plus 15 when the affiliation names one of their institutions. 0 when the
 * surname does not match at all.
 */
export function scoreAuthor(author: PubmedAuthor, client: Client, hints: string[] = []): number {
  let best = 0;

  for (const reading of readings(client)) {
    const surname = surnameScore(author, reading.family);

    if (surname === 0) continue;

    best = Math.max(best, surname + givenScore(author, reading.given));
  }

  return best === 0 ? 0 : best + (affiliationMatches(author, hints) ? 15 : 0);
}

export type MatchConfidence = "high" | "low" | "none";

export interface ClientMatch {
  /** Best position, or null when nobody (or several people equally) match. */
  position: number | null;
  confidence: MatchConfidence;
  /** Authors who could be the petitioner, best first (for the picker). */
  candidates: number[];
  /** Two or more authors fit equally well: the position is only the first of them. */
  tied?: boolean;
}

/** A pick at or above this score is "you"; the dropdown stays available. */
const HIGH_SCORE = 75;
const HIGH_LEAD = 15;
/** Below this, nobody is filled in. */
const MIN_SCORE = 40;

/**
 * Find the petitioner among a paper's authors by reasoning about the closest
 * name: surname forms (compound, hyphenated, typos), initials vs full given
 * names, either name order, and institutions. The best-scoring author is
 * filled in whenever one stands out; the user can change it.
 *   high - clearly them ("Maya Okafor" or "Okafor MA" for Maya Adaeze Okafor)
 *   low  - the closest name, filled in for the user to check
 *   none - no author's name is close: the user picks
 * `hints` are the petitioner's institutions (employer, university, CV).
 */
export function matchClient(
  article: PubmedArticle,
  client: ReturnType<typeof parseClientName>,
  hints: string[] = [],
): ClientMatch {
  if (!client) {
    return { position: null, confidence: "none", candidates: [] };
  }

  const scored = article.authors
    .map((author) => ({ author, score: scoreAuthor(author, client, hints), given: readings(client).some((reading) => surnameScore(author, reading.family) > 0 && givenScore(author, reading.given) > 0) }))
    .filter((entry) => entry.score > 0)
    .sort((a, b) => b.score - a.score || a.author.position - b.author.position);
  const candidates = scored.map((entry) => entry.author.position);
  // Authors whose given name or initials also fit.
  const named = scored.filter((entry) => entry.given);

  if (named.length > 0) {
    const [top, next] = named;
    const lead = top!.score - (next?.score ?? 0);
    const rest = candidates.filter((position) => position !== top!.author.position);

    if (top!.score >= MIN_SCORE && lead > 0) {
      return {
        position: top!.author.position,
        confidence: top!.score >= HIGH_SCORE && lead >= HIGH_LEAD ? "high" : "low",
        candidates: [top!.author.position, ...rest],
      };
    }

    // Tied (or weak): the closest one is filled in for the user to check.
    return { position: top!.author.position, confidence: "low", candidates: [top!.author.position, ...rest], tied: lead === 0 };
  }

  // Surname only (different initial): the best such author is offered, not settled.
  if (scored.length > 0) {
    return { position: scored[0]!.author.position, confidence: "low", candidates };
  }

  // No surname matches: offer the author whose whole name is closest, if any is close.
  const fuzzy = article.authors
    .map((author) => ({ author, similarity: wholeNameSimilarity(author, client) }))
    .filter((entry) => entry.similarity >= FUZZY_FLOOR)
    .sort((a, b) => b.similarity - a.similarity || a.author.position - b.author.position);

  if (fuzzy.length > 0) {
    return { position: fuzzy[0]!.author.position, confidence: "low", candidates: fuzzy.map((entry) => entry.author.position) };
  }

  return { position: null, confidence: "none", candidates: [] };
}

/**
 * The petitioner's author position in a paper: the user's own pick when they
 * made one, else the best name match. null = not found (or several
 * candidates): the user is asked to pick.
 */
export function findClientPosition(
  article: PubmedArticle,
  client: ReturnType<typeof parseClientName>,
  picked?: string,
  hints: string[] = [],
): number | null {
  const chosen = Number(picked);

  if (picked && Number.isInteger(chosen) && article.authors.some((author) => author.position === chosen)) {
    return chosen;
  }

  // Unattended (no one checks the pick here), so a dead heat is left unmarked.
  const match = matchClient(article, client, hints);

  return match.tied ? null : match.position;
}

function needs(fields: string[]): string {
  return fields.join(",");
}

const COUNTRY_NOTES: Record<string, string> = {
  empty: "PubMed lists no affiliation for this author.",
  no_country: "The affiliation does not state a country Elpis can confirm.",
  conflict: "The affiliation mentions more than one country.",
  ambiguous: "The affiliation's country is ambiguous.",
};

function authorRowsFor(
  pub: EvidenceRow,
  article: PubmedArticle,
  clientPosition: number | null,
): Record<string, string>[] {
  const rows: Record<string, string>[] = [];

  for (const author of article.authors) {
    const base = {
      pub_row_id: pub.id,
      pmid: article.pmid,
      author: author.displayName,
      position: String(author.position),
      is_client: author.position === clientPosition ? "yes" : "",
      equal_contrib: author.equalContrib ? "yes" : "",
      author_count: String(article.authorCount ?? Math.max(0, ...article.authors.map((entry) => entry.position))),
      source: "pubmed",
    };

    if (author.affiliations.length === 0) {
      rows.push({
        ...base,
        affiliation: "",
        country: "",
        affiliation_full: "",
        confidence: "low",
        needs_input: needs(["affiliation", "country"]),
        note: COUNTRY_NOTES.empty!,
        slot: `${author.position}.0`,
      });
      continue;
    }

    author.affiliations.forEach((raw, affIndex) => {
      for (const [partIndex, part] of splitLumpedAffiliation(raw).entries()) {
        const institution = extractInstitution(part);
        const country = resolveCountry(part);
        const missing: string[] = [];
        const notes: string[] = [];

        if (!institution) {
          missing.push("affiliation");
          notes.push("Could not identify the institution in the PubMed affiliation.");
        }

        if (country.confidence !== "high" || !country.country) {
          missing.push("country");
          notes.push(COUNTRY_NOTES[country.reason ?? "no_country"]!);
        }

        rows.push({
          ...base,
          affiliation: institution,
          // A low-confidence guess ("Korea") is filled in but still flagged.
          country: country.country ?? "",
          affiliation_full: part,
          confidence: missing.length === 0 ? "high" : "low",
          needs_input: needs(missing),
          note: notes.join(" "),
          slot: `${author.position}.${affIndex}${partIndex > 0 ? `.${partIndex}` : ""}`,
        });
      }
    });
  }

  return rows;
}

/**
 * Older records sometimes lump several addresses into one string separated by
 * ";". Split only when every part independently resolves to an institution
 * and a single confident country; otherwise keep the string whole (and let it
 * be flagged for the user).
 */
export function splitLumpedAffiliation(raw: string): string[] {
  if (!raw.includes(";")) {
    return [raw];
  }

  const parts = raw
    .split(";")
    .map((part) => part.trim())
    .filter(Boolean);

  const allResolve =
    parts.length > 1 &&
    parts.every(
      (part) =>
        extractInstitution(part) !== "" && resolveCountry(part).confidence === "high",
    );

  return allResolve ? parts : [raw];
}

function grantRowsFor(pub: EvidenceRow, article: PubmedArticle): Record<string, string>[] {
  const seen = new Set<string>();
  const rows: Record<string, string>[] = [];

  for (const grant of article.grants) {
    const slot = normalizeText(`${grant.agency}|${grant.grantId}`);

    if (!slot || seen.has(slot)) {
      continue;
    }

    seen.add(slot);

    const country = grant.country ? canonicalCountryName(grant.country) ?? grant.country : "";
    const missing: string[] = [];

    if (!grant.agency) {
      missing.push("agency");
    }

    if (!country) {
      missing.push("country");
    }

    rows.push({
      pub_row_id: pub.id,
      pmid: article.pmid,
      grant_no: grant.grantId,
      agency: agencyFullName(grant.agency),
      country,
      source: "pubmed",
      confidence: missing.length === 0 ? "high" : "low",
      needs_input: needs(missing),
      note: missing.includes("country") ? "PubMed does not state the funder's country." : "",
      slot,
    });
  }

  return rows;
}

function sameValues(a: Record<string, string>, b: Record<string, string>): boolean {
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]);

  for (const key of keys) {
    if ((a[key] ?? "") !== (b[key] ?? "")) {
      return false;
    }
  }

  return true;
}

/** Diff desired pipeline rows against the existing ones for one publication. */
function diffTable(
  tableKey: RowWrite["tableKey"],
  existing: EvidenceRow[],
  desired: Record<string, string>[] | null,
  plan: EnrichmentPlan,
): void {
  const auto = existing.filter((row) => row.values.source === "pubmed");

  // null = leave this publication's rows exactly as they are.
  if (desired === null) {
    return;
  }

  const userSlots = new Set(
    existing
      .filter((row) => row.values.source !== "pubmed")
      .map((row) => row.values.slot ?? "")
      .filter(Boolean),
  );
  const bySlot = new Map(auto.map((row) => [row.values.slot ?? "", row]));
  const kept = new Set<string>();

  for (const values of desired) {
    if (userSlots.has(values.slot!)) {
      continue;
    }

    const current = bySlot.get(values.slot!);

    if (current) {
      kept.add(current.id);

      if (!sameValues(current.values, values)) {
        plan.writes.push({ rowId: current.id, tableKey, values });
      }

      continue;
    }

    plan.writes.push({ tableKey, values });
  }

  for (const row of auto) {
    if (!kept.has(row.id)) {
      plan.deletes.push(row.id);
    }
  }
}

export function planPublicationEnrichment(input: EnrichmentInput): EnrichmentPlan {
  const plan: EnrichmentPlan = { writes: [], deletes: [], results: [], issnsByJournal: {} };
  const publications = sortRows(input.publications);
  const pubIds = new Set(publications.map((row) => row.id));
  const client = parseClientName(input.clientName);

  // Rows whose publication was deleted are removed regardless of source.
  for (const row of [...input.authorRows, ...input.grantRows]) {
    if (!pubIds.has(row.values.pub_row_id ?? "")) {
      plan.deletes.push(row.id);
    }
  }

  for (const pub of publications) {
    const rawPmid = pub.values.pmid?.trim() ?? "";
    const pmid = normalizePmid(rawPmid);
    const authors = input.authorRows.filter((row) => row.values.pub_row_id === pub.id);
    const grants = input.grantRows.filter((row) => row.values.pub_row_id === pub.id);
    const result: PublicationLookupResult = { pubRowId: pub.id, pmid, status: "no_pmid" };

    let desiredAuthors: Record<string, string>[] | null = [];
    let desiredGrants: Record<string, string>[] | null = [];

    if (!rawPmid) {
      result.status = "no_pmid";
    } else if (!isPmid(pmid)) {
      result.status = "invalid_pmid";
    } else if (input.articles === null) {
      // PubMed unreachable: keep whatever was there before.
      result.status = "fetch_failed";
      desiredAuthors = null;
      desiredGrants = null;
    } else {
      const article = input.articles.get(pmid);

      if (!article) {
        result.status = "not_found";
      } else {
        const similarity = titleSimilarity(pub.values.title ?? "", article.title);
        const yearOk = article.years.includes(pub.values.year?.trim() ?? "");

        result.similarity = Math.round(similarity * 100) / 100;
        result.pubmedTitle = article.title;
        result.pubmedYears = article.years;

        if (similarity < TITLE_MATCH_THRESHOLD || !yearOk) {
          result.status = "mismatch";
        } else {
          result.status = "matched";

          const clientPosition = findClientPosition(article, client, pub.values.author_position, input.clientHints ?? []);
          result.clientPosition = clientPosition ?? undefined;

          desiredAuthors = authorRowsFor(pub, article, clientPosition);
          desiredGrants = grantRowsFor(pub, article);
          result.authorRows = desiredAuthors.length;
          result.grantRows = desiredGrants.length;
          result.needsInputRows = [...desiredAuthors, ...desiredGrants].filter(
            (values) => values.needs_input,
          ).length;

          const journalKey = normalizeJournalName(pub.values.journal ?? "");

          if (journalKey && article.issns.length > 0) {
            plan.issnsByJournal[journalKey] = [
              ...new Set([...(plan.issnsByJournal[journalKey] ?? []), ...article.issns]),
            ];
          }
        }
      }
    }

    diffTable("publication_authors", authors, desiredAuthors, plan);
    diffTable("publication_grants", grants, desiredGrants, plan);
    plan.results.push(result);
  }

  plan.deletes = [...new Set(plan.deletes)];

  return plan;
}
