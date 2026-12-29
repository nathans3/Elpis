import { XMLParser } from "fast-xml-parser";
import {
  decodeEntities,
  normalizeIssn,
  squash,
  stripTags,
} from "./text";

/**
 * PubMed (NCBI E-utilities) client + parser for the publication pipeline.
 *
 * Only facts PubMed states explicitly are extracted: author names, the
 * affiliation strings attached to each author, and the GrantList (ID, agency,
 * country). Nothing is inferred here; confidence scoring happens later.
 */

export interface PubmedAuthor {
  /** 1-based author order in the paper. */
  position: number;
  lastName: string;
  foreName: string;
  initials: string;
  /** "ForeName LastName[ Suffix]" for display. */
  displayName: string;
  affiliations: string[];
  /** PubMed's EqualContrib="Y": equal contribution (co-first or co-last). */
  equalContrib?: boolean;
}

export interface PubmedGrant {
  grantId: string;
  acronym: string;
  agency: string;
  country: string;
}

export interface PubmedArticle {
  pmid: string;
  title: string;
  /** Every year the record associates with publication (print, epub). */
  years: string[];
  /** The journal issue's (print) year, the one a citation normally gives. */
  printYear?: string;
  journalTitle: string;
  isoAbbreviation: string;
  /** NLM title abbreviation (MedlineTA), e.g. "J Neurosci". */
  medlineTa: string;
  /** Normalized ISSNs (print, electronic, linking), e.g. "1529-2401" -> "15292401". */
  issns: string[];
  authors: PubmedAuthor[];
  /** Group/consortium authors are not individuals; counted, not listed. */
  collectiveAuthorCount: number;
  /** Every author position, group authors included (the "N" in "4 of N"). */
  authorCount?: number;
  grants: PubmedGrant[];
}

const parser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: "@_",
  parseTagValue: false,
  parseAttributeValue: false,
  processEntities: false,
  trimValues: true,
  // Mixed-content nodes (<i>, <sup>, ...) are kept raw and cleaned by us.
  stopNodes: ["*.ArticleTitle", "*.Affiliation"],
  isArray: (name) =>
    [
      "PubmedArticle",
      "Author",
      "AffiliationInfo",
      "Grant",
      "ISSN",
      "ArticleDate",
    ].includes(name),
});


function text(node: unknown): string {
  if (node === undefined || node === null) {
    return "";
  }

  if (typeof node === "string" || typeof node === "number") {
    return squash(decodeEntities(stripTags(String(node))));
  }

  if (typeof node === "object" && "#text" in (node as Record<string, unknown>)) {
    return text((node as Record<string, unknown>)["#text"]);
  }

  return "";
}

function obj(node: unknown): Record<string, unknown> {
  return node && typeof node === "object" ? (node as Record<string, unknown>) : {};
}

function arr(node: unknown): unknown[] {
  if (Array.isArray(node)) {
    return node;
  }

  return node === undefined || node === null ? [] : [node];
}

function printYearOf(article: Record<string, unknown>): string {
  const pubDate = obj(obj(obj(article.Journal).JournalIssue).PubDate);
  const year = text(pubDate.Year);

  return /^\d{4}$/.test(year) ? year : (text(pubDate.MedlineDate).match(/\b(19|20)\d{2}\b/)?.[0] ?? "");
}

function yearsFrom(article: Record<string, unknown>): string[] {
  const years = new Set<string>();
  const journal = obj(article.Journal);
  const pubDate = obj(obj(journal.JournalIssue).PubDate);
  const year = text(pubDate.Year);

  if (/^\d{4}$/.test(year)) {
    years.add(year);
  }

  for (const match of text(pubDate.MedlineDate).match(/\b(19|20)\d{2}\b/g) ?? []) {
    years.add(match);
  }

  for (const date of arr(article.ArticleDate)) {
    const value = text(obj(date).Year);

    if (/^\d{4}$/.test(value)) {
      years.add(value);
    }
  }

  return [...years].sort();
}

/** Parse an efetch `retmode=xml` PubmedArticleSet document. */
export function parsePubmedXml(xml: string): PubmedArticle[] {
  const doc = obj(parser.parse(xml));
  const set = obj(doc.PubmedArticleSet);
  const articles: PubmedArticle[] = [];

  for (const entry of arr(set.PubmedArticle)) {
    const citation = obj(obj(entry).MedlineCitation);
    // Only MedlineCitation/PMID identifies this record; PMIDs nested in
    // CommentsCorrections or references belong to other articles.
    const pmid = text(citation.PMID);
    const article = obj(citation.Article);
    const journal = obj(article.Journal);
    const journalInfo = obj(citation.MedlineJournalInfo);

    if (!/^\d+$/.test(pmid)) {
      continue;
    }

    const issns = new Set<string>();

    for (const issn of arr(journal.ISSN)) {
      const value = normalizeIssn(text(issn));

      if (value) {
        issns.add(value);
      }
    }

    const linking = normalizeIssn(text(journalInfo.ISSNLinking));

    if (linking) {
      issns.add(linking);
    }

    const authors: PubmedAuthor[] = [];
    let collectiveAuthorCount = 0;
    let position = 0;

    for (const raw of arr(obj(article.AuthorList).Author)) {
      const author = obj(raw);

      if (author["@_ValidYN"] === "N") {
        continue;
      }

      position += 1;

      if (author.CollectiveName !== undefined && author.LastName === undefined) {
        collectiveAuthorCount += 1;
        continue;
      }

      const lastName = text(author.LastName);
      const foreName = text(author.ForeName);
      const suffix = text(author.Suffix);

      if (!lastName) {
        continue;
      }

      authors.push({
        position,
        lastName,
        foreName,
        initials: text(author.Initials),
        // Initials-only records ("Okafor MA") read as "M. A. Okafor".
        displayName: squash(
          `${foreName || text(author.Initials).replace(/[^A-Za-z]/g, "").split("").map((letter) => `${letter}.`).join(" ")} ${lastName}${suffix ? ` ${suffix}` : ""}`,
        ),
        affiliations: arr(author.AffiliationInfo)
          .map((info) => text(obj(info).Affiliation))
          .filter(Boolean),
        equalContrib: String(author["@_EqualContrib"] ?? "").toUpperCase() === "Y",
      });
    }

    const grants: PubmedGrant[] = [];

    for (const raw of arr(obj(article.GrantList).Grant)) {
      const grant = obj(raw);
      grants.push({
        grantId: text(grant.GrantID),
        acronym: text(grant.Acronym),
        agency: text(grant.Agency),
        country: text(grant.Country),
      });
    }

    articles.push({
      pmid,
      title: text(article.ArticleTitle),
      years: yearsFrom(article),
      printYear: printYearOf(article),
      journalTitle: text(journal.Title),
      isoAbbreviation: text(journal.ISOAbbreviation),
      medlineTa: text(journalInfo.MedlineTA),
      issns: [...issns],
      authors,
      collectiveAuthorCount,
      authorCount: position,
      grants,
    });
  }

  return articles;
}

// --- Network ------------------------------------------------------------------

export type PubmedFetcher = (pmids: string[]) => Promise<Map<string, PubmedArticle>>;

const EFETCH = "https://eutils.ncbi.nlm.nih.gov/entrez/eutils/efetch.fcgi";
const BATCH_SIZE = 150;
/** NCBI allows 3 requests/second without an API key. */
const MIN_INTERVAL_MS = 400;

class PermanentError extends Error {}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * One limiter for every PubMed request this server makes (intake look-ups and
 * pipeline runs together), so concurrent users stay under NCBI's limit.
 */
let nextSlot = 0;

export async function takeSlot(apiKey: string): Promise<void> {
  const interval = apiKey ? 110 : MIN_INTERVAL_MS;
  const now = Date.now();
  const at = Math.max(now, nextSlot);
  nextSlot = at + interval;

  if (at > now) {
    await sleep(at - now);
  }
}

async function fetchBatch(ids: string[], apiKey: string): Promise<string> {
  const params = new URLSearchParams({
    db: "pubmed",
    retmode: "xml",
    tool: "elpis",
    id: ids.join(","),
  });

  // NCBI asks tools to identify a contact; only an app mailbox, never a user's.
  if (process.env.PUBMED_EMAIL) {
    params.set("email", process.env.PUBMED_EMAIL);
  }

  if (apiKey) {
    params.set("api_key", apiKey);
  }

  for (let attempt = 0; attempt < 3; attempt += 1) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 20_000);

    try {
      await takeSlot(apiKey);
      const response = await fetch(`${EFETCH}?${params.toString()}`, {
        signal: controller.signal,
        cache: "no-store",
      });

      if (response.ok) {
        return await response.text();
      }

      if (response.status !== 429 && response.status < 500) {
        // Client errors are permanent: do not retry.
        throw new PermanentError(`pubmed_http_${response.status}`);
      }
    } catch (error) {
      if (attempt === 2 || error instanceof PermanentError) {
        throw error;
      }
    } finally {
      clearTimeout(timer);
    }

    await sleep(1000 * (attempt + 1));
  }

  throw new Error("pubmed_unavailable");
}

/**
 * Fetch PubMed records for the given PMIDs. PMIDs PubMed does not return are
 * simply absent from the map (the caller reports them as "not found").
 * Throws when PubMed cannot be reached so nothing is overwritten on failure.
 */
export function createPubmedFetcher(apiKey = ""): PubmedFetcher {
  return async (pmids) => {
    const unique = [...new Set(pmids.filter((id) => /^\d+$/.test(id)))];
    const result = new Map<string, PubmedArticle>();

    for (let start = 0; start < unique.length; start += BATCH_SIZE) {
      if (start > 0) {
        await sleep(MIN_INTERVAL_MS);
      }

      const xml = await fetchBatch(unique.slice(start, start + BATCH_SIZE), apiKey);

      for (const article of parsePubmedXml(xml)) {
        result.set(article.pmid, article);
      }
    }

    return result;
  };
}
