import "server-only";
import { takeSlot } from "./pubmed";
import { titleSimilarity, titleTokens } from "./text";

export { titleSimilarity };

/**
 * Turns DOIs and PMCIDs (as written on a CV) into PubMed IDs, and PMIDs into
 * PMCIDs (for open-access full text). Uses NCBI's ID converter for papers in
 * PubMed Central and an ESearch [doi] query for the rest, through the shared
 * NCBI rate limiter. Network failures leave identifiers unresolved; they never
 * throw.
 */

const IDCONV = "https://pmc.ncbi.nlm.nih.gov/tools/idconv/api/v1/articles/";
const ESEARCH = "https://eutils.ncbi.nlm.nih.gov/entrez/eutils/esearch.fcgi";

export interface IdRecord {
  pmid: string;
  pmcid: string;
  doi: string;
}

function lookupOff(): boolean {
  return process.env.FULLTEXT_LOOKUP === "off" || process.env.NCBI_LOOKUP === "off";
}

function contact(params: URLSearchParams) {
  params.set("tool", "elpis");

  if (process.env.PUBMED_EMAIL) {
    params.set("email", process.env.PUBMED_EMAIL);
  }
}

async function getJson(url: string): Promise<unknown> {
  const apiKey = process.env.PUBMED_API_KEY ?? "";
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15_000);

  try {
    await takeSlot(apiKey);
    const response = await fetch(url, { signal: controller.signal, cache: "no-store" });

    return response.ok ? await response.json() : null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/** Look up any mix of PMIDs, PMCIDs and DOIs (up to 200 at a time). */
export async function convertIds(ids: string[]): Promise<IdRecord[]> {
  const unique = [...new Set(ids.map((id) => id.trim()).filter(Boolean))];

  if (unique.length === 0 || lookupOff()) {
    return [];
  }

  const records: IdRecord[] = [];

  for (let start = 0; start < unique.length; start += 200) {
    const params = new URLSearchParams({ ids: unique.slice(start, start + 200).join(","), format: "json" });
    contact(params);
    const data = (await getJson(`${IDCONV}?${params.toString()}`)) as { records?: Record<string, unknown>[] } | null;

    for (const record of data?.records ?? []) {
      if (record.status === "error") continue;

      records.push({
        pmid: record.pmid ? String(record.pmid) : "",
        pmcid: record.pmcid ? String(record.pmcid) : "",
        doi: record.doi ? String(record.doi).toLowerCase() : "",
      });
    }
  }

  return records;
}

async function pmidForDoi(doi: string): Promise<string> {
  const params = new URLSearchParams({ db: "pubmed", term: `${doi}[doi]`, retmode: "json" });
  contact(params);

  if (process.env.PUBMED_API_KEY) {
    params.set("api_key", process.env.PUBMED_API_KEY);
  }

  const data = (await getJson(`${ESEARCH}?${params.toString()}`)) as { esearchresult?: { idlist?: string[] } } | null;
  const list = data?.esearchresult?.idlist ?? [];

  return list.length === 1 ? list[0]! : "";
}

/** PMIDs for the DOIs and PMCIDs found in a document. */
export async function pmidsFromIdentifiers(dois: string[], pmcids: string[]): Promise<string[]> {
  if (lookupOff()) {
    return [];
  }

  const converted = await convertIds([...pmcids, ...dois]);
  const found = new Set(converted.map((record) => record.pmid).filter(Boolean));
  const resolvedDois = new Set(converted.map((record) => record.doi).filter(Boolean));

  for (const doi of dois.slice(0, 200)) {
    if (!resolvedDois.has(doi.toLowerCase())) {
      const pmid = await pmidForDoi(doi);

      if (pmid) found.add(pmid);
    }
  }

  return [...found];
}

const ESUMMARY = "https://eutils.ncbi.nlm.nih.gov/entrez/eutils/esummary.fcgi";

function words(title: string): string[] {
  return titleTokens(title);
}

/** The minimum title similarity for a title-only match to count. */
export const TITLE_MATCH_THRESHOLD = 0.9;

async function esearch(term: string, max = 5): Promise<string[]> {
  const params = new URLSearchParams({ db: "pubmed", term, retmode: "json", retmax: String(max) });
  contact(params);

  if (process.env.PUBMED_API_KEY) {
    params.set("api_key", process.env.PUBMED_API_KEY);
  }

  const data = (await getJson(`${ESEARCH}?${params.toString()}`)) as { esearchresult?: { idlist?: string[] } } | null;

  return data?.esearchresult?.idlist ?? [];
}

async function titlesFor(pmids: string[]): Promise<Map<string, string>> {
  const params = new URLSearchParams({ db: "pubmed", id: pmids.join(","), retmode: "json" });
  contact(params);

  if (process.env.PUBMED_API_KEY) {
    params.set("api_key", process.env.PUBMED_API_KEY);
  }

  const data = (await getJson(`${ESUMMARY}?${params.toString()}`)) as { result?: Record<string, { title?: string }> } | null;
  const titles = new Map<string, string>();

  for (const pmid of pmids) {
    const title = data?.result?.[pmid]?.title;

    if (title) titles.set(pmid, title);
  }

  return titles;
}

/**
 * The PMID of a paper known only by its title (and year). Accepts a candidate
 * only when PubMed's title matches closely (TITLE_MATCH_THRESHOLD) and no
 * other candidate matches as well.
 */
export async function pmidForTitle(title: string, year = ""): Promise<string> {
  const cleaned = title.replace(/["“”\[\]]/g, " ").replace(/\s+/g, " ").trim().replace(/\.$/, "");

  if (lookupOff() || words(cleaned).length < 3) {
    return "";
  }

  const dated = /^\d{4}$/.test(year) ? ` AND ${Number(year) - 1}:${Number(year) + 1}[dp]` : "";
  let ids = await esearch(`"${cleaned}"[ti]${dated}`);

  if (ids.length === 0) {
    ids = await esearch(`${words(cleaned).filter((word) => word.length > 3).slice(0, 12).join(" AND ")}[ti]${dated}`);
  }

  if (ids.length === 0) {
    return "";
  }

  const titles = await titlesFor(ids);
  const scored = [...titles.entries()]
    .map(([pmid, found]) => ({ pmid, score: titleSimilarity(cleaned, found) }))
    .filter((candidate) => candidate.score >= TITLE_MATCH_THRESHOLD)
    .sort((a, b) => b.score - a.score);

  if (scored.length === 0 || (scored.length > 1 && scored[1]!.score === scored[0]!.score)) {
    return "";
  }

  return scored[0]!.pmid;
}

export interface CvPaper {
  title: string;
  journal: string;
  year: string;
  pmid: string;
  doi: string;
}

/**
 * Resolve every paper listed on a CV to a PMID: written PMIDs first, then
 * DOIs and PMCIDs, then the title. Returns all PMIDs found and the papers
 * PubMed could not match.
 */
export async function resolveCvPapers(
  papers: CvPaper[],
  dois: string[],
  pmcids: string[],
  pmids: string[],
): Promise<{ pmids: string[]; unfound: CvPaper[]; papers: CvPaper[] }> {
  const found = new Set(pmids.filter(Boolean));

  if (lookupOff()) {
    return { pmids: [...found], unfound: papers.filter((paper) => !paper.pmid), papers };
  }

  const allDois = [...new Set([...dois, ...papers.map((paper) => paper.doi)].map((doi) => doi.toLowerCase().trim()).filter(Boolean))];
  const converted = await convertIds([...pmcids, ...allDois]);
  const byDoi = new Map(converted.filter((record) => record.doi && record.pmid).map((record) => [record.doi, record.pmid]));

  for (const record of converted) {
    if (record.pmid) found.add(record.pmid);
  }

  for (const doi of allDois.slice(0, 200)) {
    if (!byDoi.has(doi)) {
      const pmid = await pmidForDoi(doi);

      if (pmid) {
        byDoi.set(doi, pmid);
        found.add(pmid);
      }
    }
  }

  const resolved: CvPaper[] = [];

  for (const paper of papers) {
    let pmid = paper.pmid || (paper.doi ? byDoi.get(paper.doi.toLowerCase()) ?? "" : "");

    if (!pmid && paper.title) {
      pmid = await pmidForTitle(paper.title, paper.year);
    }

    if (pmid) found.add(pmid);
    resolved.push({ ...paper, pmid });
  }

  return { pmids: [...found], unfound: resolved.filter((paper) => !paper.pmid), papers: resolved };
}
