import "server-only";
import type { PubmedArticle, PubmedAuthor } from "./pubmed";
import { canonicalCountryName, resolveCountry } from "./country";
import { normalizeText } from "./text";

/**
 * Fills in what PubMed leaves out about co-authors. Older PubMed records list
 * an affiliation for the first author only, and some list none, so the
 * collaborator table would be missing institutions and countries that are
 * known elsewhere. For every author still lacking an affiliation (or whose
 * affiliation names no country), this looks the paper up in:
 *   1. OpenAlex (institution names with ISO country codes, per authorship)
 *   2. Europe PMC (per-author affiliation strings)
 * and adds what they state to the author. Nothing is guessed: an author is
 * only matched by surname (and order), and only stated affiliations are used.
 * Network failures leave the authors as they were.
 */

type Json = Record<string, unknown>;
export type JsonGet = (url: string) => Promise<Json | null>;

const arr = (value: unknown): Json[] => (Array.isArray(value) ? (value as Json[]) : []);
const str = (value: unknown): string => (typeof value === "string" ? value : typeof value === "number" ? String(value) : "");
const MAILTO = process.env.OPENALEX_EMAIL ?? "";

const defaultGet: JsonGet = async (url) => {
  try {
    const response = await fetch(url, {
      cache: "no-store",
      headers: { "User-Agent": `Elpis petition builder${MAILTO ? ` (mailto:${MAILTO})` : ""}` },
      signal: AbortSignal.timeout(20_000),
    });

    return response.ok ? ((await response.json()) as Json) : null;
  } catch {
    return null;
  }
};

function lookupOff(): boolean {
  return process.env.AFFILIATION_LOOKUP === "off" || process.env.OPENALEX_PROVIDER === "off";
}

let regionNames: Intl.DisplayNames | null = null;

/** "US" -> "USA", "GB" -> "UK", "DE" -> "Germany" (the table's country names). */
export function countryFromIso(code: string): string {
  const iso = code.trim().toUpperCase();

  if (!/^[A-Z]{2}$/.test(iso)) return "";

  try {
    regionNames ??= new Intl.DisplayNames(["en"], { type: "region" });
    const name = regionNames.of(iso) ?? "";

    return canonicalCountryName(name) ?? name;
  } catch {
    return "";
  }
}

const surname = (value: string) => normalizeText(value).replace(/\s+/g, "");

/** Whether an author still needs an affiliation or a country. */
export function authorNeedsAffiliation(author: PubmedAuthor): boolean {
  if (author.affiliations.length === 0) return true;

  return author.affiliations.every((affiliation) => !resolveCountry(affiliation).country);
}

/**
 * Pick the record for a PubMed author from another source's author list:
 * same position with the same surname, else the only author with that surname.
 */
function pick<T>(author: PubmedAuthor, list: T[], lastNameOf: (entry: T) => string): T | null {
  const target = surname(author.lastName);
  const at = list[author.position - 1];

  if (at && surname(lastNameOf(at)).endsWith(target)) return at;

  const same = list.filter((entry) => {
    const other = surname(lastNameOf(entry));

    return other === target || other.endsWith(target);
  });

  return same.length === 1 ? same[0]! : null;
}

/** Add stated affiliations to an author that lacks them (or lacks a country). */
function merge(author: PubmedAuthor, found: string[]): boolean {
  const extra = found.map((value) => value.trim()).filter(Boolean);

  if (extra.length === 0) return false;

  if (author.affiliations.length === 0) {
    author.affiliations = [...new Set(extra)];

    return true;
  }

  // PubMed has the institution but no country: keep PubMed's, add the ones that name a country.
  const withCountry = extra.filter((value) => resolveCountry(value).country);

  if (withCountry.length === 0) return false;

  author.affiliations = [...new Set([...author.affiliations, ...withCountry])];

  return true;
}

async function fromOpenAlex(articles: PubmedArticle[], get: JsonGet): Promise<number> {
  let filled = 0;

  for (let start = 0; start < articles.length; start += 50) {
    const batch = articles.slice(start, start + 50);
    const params = new URLSearchParams({
      filter: `pmid:${batch.map((article) => article.pmid).join("|")}`,
      "per-page": "50",
      select: "ids,authorships",
    });

    if (MAILTO) params.set("mailto", MAILTO);
    if (process.env.OPENALEX_API_KEY) params.set("api_key", process.env.OPENALEX_API_KEY);

    const page = await get(`https://api.openalex.org/works?${params.toString()}`);
    const byPmid = new Map<string, Json[]>();

    for (const work of arr(page?.results)) {
      const pmid = str((work.ids as Json | undefined)?.pmid).replace(/\D+/g, "");

      if (pmid) byPmid.set(pmid, arr(work.authorships));
    }

    for (const article of batch) {
      const authorships = byPmid.get(article.pmid);

      if (!authorships) continue;

      for (const author of article.authors) {
        if (!authorNeedsAffiliation(author)) continue;

        const match = pick(author, authorships, (entry) => {
          const name = str((entry.author as Json | undefined)?.display_name) || str(entry.raw_author_name);

          return name.split(/\s+/).pop() ?? "";
        });

        if (!match) continue;

        const raw = arr(match.raw_affiliation_strings as unknown).map(str).filter(Boolean);
        const institutions = arr(match.institutions).map((institution) => {
          const name = str(institution.display_name);
          const country = countryFromIso(str(institution.country_code));

          return name ? (country ? `${name}, ${country}` : name) : "";
        });
        // Prefer the institution records (they carry the country); the raw
        // strings fill in when OpenAlex has no institution record.
        const found = institutions.some(Boolean) ? institutions : raw;

        if (merge(author, found)) filled += 1;
      }
    }
  }

  return filled;
}

async function fromEuropePmc(articles: PubmedArticle[], get: JsonGet): Promise<number> {
  let filled = 0;

  for (const article of articles) {
    if (!article.authors.some(authorNeedsAffiliation)) continue;

    const params = new URLSearchParams({ query: `EXT_ID:${article.pmid} AND SRC:MED`, resultType: "core", format: "json", pageSize: "1" });
    const data = await get(`https://www.ebi.ac.uk/europepmc/webservices/rest/search?${params.toString()}`);
    const result = arr((data?.resultList as Json | undefined)?.result)[0];
    const authors = arr((result?.authorList as Json | undefined)?.author);

    if (authors.length === 0) continue;

    for (const author of article.authors) {
      if (!authorNeedsAffiliation(author)) continue;

      const match = pick(author, authors, (entry) => str(entry.lastName) || str(entry.fullName).split(/\s+/).shift() || "");

      if (!match) continue;

      const affiliations = arr((match.authorAffiliationDetailsList as Json | undefined)?.authorAffiliation).map((entry) => str(entry.affiliation));

      if (merge(author, affiliations)) filled += 1;
    }
  }

  return filled;
}

/**
 * Complete the affiliations of every author that PubMed leaves without one
 * (or without a country), in place. Returns how many authors were filled.
 */
export async function completeAuthorAffiliations(articles: Map<string, PubmedArticle>, get: JsonGet = defaultGet): Promise<number> {
  // Turned off for the default network client only (tests pass recorded responses).
  if (get === defaultGet && lookupOff()) return 0;

  const needing = () => [...articles.values()].filter((article) => article.authors.some(authorNeedsAffiliation));
  let filled = 0;

  if (needing().length > 0) filled += await fromOpenAlex(needing(), get);
  if (needing().length > 0) filled += await fromEuropePmc(needing(), get);

  return filled;
}
