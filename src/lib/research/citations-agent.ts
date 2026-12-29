import "server-only";
import { z } from "zod/v4";
import { deleteRow, getInputs, linkEvidenceCriteria, listEvidence, listRows, renameEvidence, setInputs } from "@/lib/db/repository";
import { excerptCitingPdf, excerptLabel } from "@/lib/pdf/excerpt";
import { publicationIndex, type PublicationRef } from "@/lib/pipeline/views";
import { decodeEntities, normalizeText, stripTags } from "@/lib/pipeline/text";
import { findOpenAccessPdf } from "@/lib/pipeline/fulltext";
import { storeGeneratedPdf } from "@/lib/pipeline/store";
import { serverEnv } from "@/lib/env";
import { saveRow } from "@/lib/records/save-row";
import { evidenceBytes, extractPdfText } from "@/lib/quotes/verify";
import { captureAsExhibit, quoteOnPage, readPdfWithClaude, researchEnabled } from "./agent";
import { findOpenCitation, openReading, parseOpenCitations, pickExcerpt, whoPhrase, type OpenCitation } from "./citing-open";
import { countryFromIso } from "@/lib/pipeline/author-affiliations";
import { continentsOf } from "./continents";
import { prestigeOf, PRESTIGIOUS } from "./prestige";
import { featuredCitations, shortlistCitations, type CitingCandidate } from "./citation-shortlist";
import { reportPdf } from "./report-pdf";
import { checkOpenAlexBudget, OpenAlexBudgetError } from "./openalex";
import { fetchIcite } from "@/lib/metrics/providers";
import type { JobContext } from "./jobs";

/**
 * The papers that cite the petitioner's work, studied carefully. One job
 * feeds three sections:
 *   - IV.B2 citation history: totals, institutions, countries and continents,
 *     fields and funders, plus the world map (OpenAlex; no Claude needed);
 *   - IV.B3 work widely cited: a diverse, prestigious shortlist of citing
 *     papers, each filed as an exhibit, read in full to see how often and
 *     where it cites the work and how it used it; one-line commentary for
 *     Table 5 and plain-language worked examples for the 2-3 most telling;
 *   - IV.B6 selective recognition: review articles that chose the work among
 *     the few studies they discuss.
 * Sources: OpenAlex (cites:), Europe PMC citations and Semantic Scholar
 * citations, merged. Everything quoted is checked against the filed PDF.
 */

export const CITATION_INDEX_KEY = "citation_index";

const MAILTO = process.env.OPENALEX_EMAIL ?? "";
const MAX_PER_PAPER = 400;

type Json = Record<string, unknown>;
const arr = (value: unknown): Json[] => (Array.isArray(value) ? (value as Json[]) : []);
const str = (value: unknown): string => (typeof value === "string" ? value : typeof value === "number" ? String(value) : "");

async function getJson(url: string, headers: Record<string, string> = {}): Promise<Json | null> {
  try {
    let response: Response | null = null;

    // Semantic Scholar's open API answers 429 when busy: wait and try again.
    for (let attempt = 0; attempt < 4; attempt += 1) {
      response = await fetch(url, {
        cache: "no-store",
        headers: { "User-Agent": `Elpis petition builder${MAILTO ? ` (mailto:${MAILTO})` : ""}`, ...headers },
        signal: AbortSignal.timeout(25_000),
      });

      if (!(response.status === 429 || response.status >= 500) || !url.includes("semanticscholar.org")) break;

      await new Promise((resolve) => setTimeout(resolve, 1500 * 2 ** attempt));
    }

    if (!response) return null;
    if (url.includes("api.openalex.org")) await checkOpenAlexBudget(response);

    return response.ok ? ((await response.json()) as Json) : null;
  } catch (error) {
    if (error instanceof OpenAlexBudgetError) throw error;

    return null;
  }
}

const openAlex = (path: string, params: Record<string, string>) => {
  const query = new URLSearchParams(params);

  if (MAILTO) query.set("mailto", MAILTO);
  if (process.env.OPENALEX_API_KEY) query.set("api_key", process.env.OPENALEX_API_KEY);

  return `https://api.openalex.org/${path}?${query.toString()}`;
};

/** One paper that cites one of the petitioner's papers (kept as data, not shown as a form). */
export interface CitingWork {
  key: string;
  pubRowId: string;
  title: string;
  journal: string;
  year: number;
  doi: string;
  pmid: string;
  pmcid: string;
  openalexId: string;
  sourceId: string;
  type: string;
  authors: string[];
  institutions: string[];
  /** ISO 3166-1 alpha-2. */
  countries: string[];
  field: string;
  /** OpenAlex's topic of the paper ("Coronavirus disease"): the search word for a review's field. */
  topic?: string;
  funders: string[];
  pdfUrl: string;
  /** 0..1 journal standing. */
  journalScore: number;
  referencesCount: number;
  /** Which databases listed it. */
  sources: string[];
}

export function citingKey(work: Pick<CitingWork, "doi" | "pmid" | "title">): string {
  if (work.doi) return `doi:${work.doi.toLowerCase().replace(/^https?:\/\/(dx\.)?doi\.org\//, "")}`;
  if (work.pmid) return `pmid:${work.pmid}`;

  return `title:${normalizeText(work.title).slice(0, 120)}`;
}

function fromOpenAlex(work: Json, pubRowId: string): CitingWork {
  const ids = (work.ids as Json | undefined) ?? {};
  const authorships = arr(work.authorships);
  const institutions = new Set<string>();
  const countries = new Set<string>();

  for (const authorship of authorships) {
    for (const institution of arr(authorship.institutions)) {
      if (str(institution.display_name)) institutions.add(str(institution.display_name));
      if (str(institution.country_code)) countries.add(str(institution.country_code).toUpperCase());
    }

    for (const code of arr(authorship.countries as unknown)) {
      if (str(code)) countries.add(str(code).toUpperCase());
    }
  }

  const location = (work.primary_location as Json | undefined) ?? {};
  const source = (location.source as Json | undefined) ?? {};
  const oa = (work.best_oa_location as Json | undefined) ?? {};
  const record: CitingWork = {
    key: "",
    pubRowId,
    title: plainTitle(str(work.title) || str(work.display_name)),
    journal: str(source.display_name),
    year: Number(work.publication_year) || 0,
    doi: str(work.doi).replace(/^https?:\/\/(dx\.)?doi\.org\//, "").toLowerCase(),
    pmid: str(ids.pmid).replace(/\D+/g, ""),
    pmcid: str(ids.pmcid).match(/PMC\d+/)?.[0] ?? "",
    openalexId: str(work.id).replace(/^https:\/\/openalex\.org\//, ""),
    sourceId: str(source.id).replace(/^https:\/\/openalex\.org\//, ""),
    type: str(work.type),
    authors: authorships.map((authorship) => str((authorship.author as Json | undefined)?.display_name)).filter(Boolean).slice(0, 12),
    institutions: [...institutions],
    countries: [...countries],
    field: str(((work.primary_topic as Json | undefined)?.field as Json | undefined)?.display_name),
    topic: str((work.primary_topic as Json | undefined)?.display_name),
    funders: arr(work.funders ?? work.grants).map((entry) => str(entry.display_name ?? entry.funder_display_name)).filter(Boolean),
    pdfUrl: str(oa.pdf_url),
    journalScore: 0,
    referencesCount: Number(work.referenced_works_count) || arr(work.referenced_works).length,
    sources: ["OpenAlex"],
  };

  record.key = citingKey(record);

  return record;
}

const SELECT = "id,doi,ids,title,display_name,publication_year,type,primary_location,authorships,best_oa_location,primary_topic,funders,referenced_works_count";

async function openAlexCiting(pub: PublicationRef): Promise<CitingWork[]> {
  const workId = pub.pmid ? str((await getJson(openAlex(`works/pmid:${pub.pmid}`, { select: "id" })))?.id).replace(/^https:\/\/openalex\.org\//, "") : "";

  if (!workId) return [];

  const works: CitingWork[] = [];
  let cursor = "*";

  while (cursor && works.length < MAX_PER_PAPER) {
    const page = await getJson(openAlex("works", { filter: `cites:${workId}`, "per-page": "200", cursor, select: SELECT }));

    if (!page) break;

    for (const work of arr(page.results)) works.push(fromOpenAlex(work, pub.rowId));

    cursor = str((page.meta as Json | undefined)?.next_cursor);

    if (arr(page.results).length === 0) break;
  }

  return works;
}

async function europePmcCiting(pub: PublicationRef): Promise<{ pmid: string; title: string; journal: string; year: number }[]> {
  if (!pub.pmid) return [];

  const data = await getJson(`https://www.ebi.ac.uk/europepmc/webservices/rest/MED/${pub.pmid}/citations?format=json&pageSize=1000`);

  return arr((data?.citationList as Json | undefined)?.citation).map((entry) => ({
    pmid: str(entry.source) === "MED" ? str(entry.id) : "",
    title: plainTitle(str(entry.title)),
    journal: str(entry.journalAbbreviation),
    year: Number(entry.pubYear) || 0,
  }));
}

async function semanticScholarCiting(pub: PublicationRef): Promise<{ doi: string; pmid: string; title: string; journal: string; year: number }[]> {
  if (!pub.pmid) return [];

  const key = process.env.SEMANTIC_SCHOLAR_API_KEY ?? "";
  const data = await getJson(
    `https://api.semanticscholar.org/graph/v1/paper/PMID:${pub.pmid}/citations?fields=title,year,venue,externalIds&limit=1000`,
    key ? { "x-api-key": key } : {},
  );

  return arr(data?.data).map((entry) => {
    const paper = (entry.citingPaper as Json | undefined) ?? {};
    const ids = (paper.externalIds as Json | undefined) ?? {};

    return { doi: str(ids.DOI).toLowerCase(), pmid: str(ids.PubMed), title: plainTitle(str(paper.title)), journal: str(paper.venue), year: Number(paper.year) || 0 };
  });
}

/** Look extra citing papers (from Europe PMC / Semantic Scholar) up in OpenAlex for affiliations. */
async function openAlexByIds(pubRowId: string, ids: { doi: string; pmid: string }[]): Promise<CitingWork[]> {
  const found: CitingWork[] = [];
  const dois = ids.map((id) => id.doi).filter(Boolean);
  const pmids = ids.filter((id) => !id.doi && id.pmid).map((id) => id.pmid);

  for (let start = 0; start < dois.length; start += 50) {
    const page = await getJson(openAlex("works", { filter: `doi:${dois.slice(start, start + 50).join("|")}`, "per-page": "50", select: SELECT }));

    for (const work of arr(page?.results)) found.push(fromOpenAlex(work, pubRowId));
  }

  for (let start = 0; start < pmids.length; start += 50) {
    const page = await getJson(openAlex("works", { filter: `pmid:${pmids.slice(start, start + 50).join("|")}`, "per-page": "50", select: SELECT }));

    for (const work of arr(page?.results)) found.push(fromOpenAlex(work, pubRowId));
  }

  return found;
}

/** Journal standing from OpenAlex source statistics (2-year mean citedness, 0..1). */
async function journalScores(sourceIds: string[]): Promise<Map<string, number>> {
  const scores = new Map<string, number>();
  const unique = [...new Set(sourceIds.filter(Boolean))];

  for (let start = 0; start < unique.length; start += 50) {
    const page = await getJson(openAlex("sources", { filter: `openalex_id:${unique.slice(start, start + 50).join("|")}`, "per-page": "50", select: "id,summary_stats" }));

    for (const source of arr(page?.results)) {
      const citedness = Number((source.summary_stats as Json | undefined)?.["2yr_mean_citedness"]) || 0;
      scores.set(str(source.id).replace(/^https:\/\/openalex\.org\//, ""), Math.min(1, citedness / 10));
    }
  }

  return scores;
}

/** Every citing paper of one of the petitioner's papers, from the three databases, merged. */
export async function collectCiting(pub: PublicationRef): Promise<CitingWork[]> {
  const [fromOA, fromEPMC, fromS2] = await Promise.all([openAlexCiting(pub), europePmcCiting(pub), semanticScholarCiting(pub)]);
  const merged = mergeCiting(pub.rowId, fromOA, fromEPMC, fromS2);
  const missing = merged.filter((work) => !work.openalexId && (work.doi || work.pmid));

  if (missing.length > 0) {
    const looked = await openAlexByIds(pub.rowId, missing.map((work) => ({ doi: work.doi, pmid: work.pmid })));
    const byKey = new Map(looked.map((work) => [work.key, work]));

    for (let index = 0; index < merged.length; index += 1) {
      const better = byKey.get(merged[index]!.key) ?? (merged[index]!.pmid ? looked.find((work) => work.pmid === merged[index]!.pmid) : undefined);

      if (better) merged[index] = { ...better, sources: [...new Set([...merged[index]!.sources, ...better.sources])] };
    }
  }

  const scores = await journalScores(merged.map((work) => work.sourceId));

  return merged.map((work) => ({ ...work, journalScore: scores.get(work.sourceId) ?? 0 }));
}

/** Merge the three databases' lists (pure, tested): by DOI, then PMID, then normalised title. */
export function mergeCiting(
  pubRowId: string,
  fromOA: CitingWork[],
  fromEPMC: { pmid: string; title: string; journal: string; year: number }[],
  fromS2: { doi: string; pmid: string; title: string; journal: string; year: number }[],
): CitingWork[] {
  const byKey = new Map<string, CitingWork>();
  const byPmid = new Map<string, CitingWork>();
  const byTitle = new Map<string, CitingWork>();
  const titleKey = (title: string) => normalizeText(title).slice(0, 120);
  const index = (work: CitingWork) => {
    byKey.set(work.key, work);
    if (work.pmid) byPmid.set(work.pmid, work);
    if (work.title) byTitle.set(titleKey(work.title), work);
  };

  fromOA.forEach(index);

  const add = (entry: { doi?: string; pmid: string; title: string; journal: string; year: number }, source: string) => {
    const doi = (entry.doi ?? "").toLowerCase();
    const existing =
      (doi ? byKey.get(`doi:${doi}`) : undefined) ?? (entry.pmid ? byPmid.get(entry.pmid) : undefined) ?? (entry.title ? byTitle.get(titleKey(entry.title)) : undefined);

    if (existing) {
      if (!existing.sources.includes(source)) existing.sources.push(source);
      if (!existing.pmid && entry.pmid) existing.pmid = entry.pmid;

      return;
    }

    if (!entry.title) return;

    const work: CitingWork = {
      key: "",
      pubRowId,
      title: entry.title,
      journal: entry.journal,
      year: entry.year,
      doi,
      pmid: entry.pmid,
      pmcid: "",
      openalexId: "",
      sourceId: "",
      type: "",
      authors: [],
      institutions: [],
      countries: [],
      field: "",
      funders: [],
      pdfUrl: "",
      journalScore: 0,
      referencesCount: 0,
      sources: [source],
    };
    work.key = citingKey(work);
    index(work);
  };

  fromEPMC.forEach((entry) => add(entry, "Europe PMC"));
  fromS2.forEach((entry) => add(entry, "Semantic Scholar"));

  return [...new Map([...byKey.values()].map((work) => [work.key, work])).values()];
}

/** The citation-history figures (IV.B2) from every citing paper (pure, tested). */
export function citationTotals(all: CitingWork[]) {
  const unique = new Map(all.map((work) => [work.key, work]));
  const institutions = new Map<string, number>();
  const countries = new Map<string, number>();
  const fields = new Set<string>();
  const funders = new Set<string>();

  for (const work of unique.values()) {
    work.institutions.forEach((name) => institutions.set(name, (institutions.get(name) ?? 0) + 1));
    work.countries.forEach((code) => countries.set(code, (countries.get(code) ?? 0) + 1));
    if (work.field) fields.add(work.field);
    work.funders.forEach((name) => funders.add(name));
  }

  const notable = PRESTIGIOUS.filter((entry) => [...institutions.keys()].some((name) => entry.pattern.test(name)))
    .sort((a, b) => b.tier - a.tier || Number(Boolean(b.ivy)) - Number(Boolean(a.ivy)))
    .map((entry) => entry.name);

  return {
    /** Citations of all the petitioner's papers together (a paper citing two counts twice). */
    citations: all.length,
    citingWorks: unique.size,
    institutions,
    countries,
    continents: continentsOf(countries.keys()),
    fields: [...fields],
    funders: [...funders],
    notable: [...new Set(notable)].slice(0, 6),
  };
}

// ---------------------------------------------------------------------------

const Reading = z.object({
  cites_the_paper: z.boolean().describe("True only if this article really cites the petitioner's paper."),
  times_cited: z.number().describe("How many times the petitioner's paper is cited in the body of this article (count every in-text citation)."),
  sections: z.array(z.string()).describe("The sections where it is cited, e.g. 'Introduction', 'Results', 'Discussion', 'Methods'."),
  how_used: z.enum(["built_on", "method_adopted", "validated_results", "explained_results", "new_direction", "highlighted_in_review", "background"]),
  relevance: z.number().describe("1 = passing mention … 5 = central to this article."),
  one_liner: z
    .string()
    .describe("One sentence for a petition table, first person, naming the citing researchers' best-known institution and country, e.g. 'Researchers at Harvard Medical School used my findings to explain why …'. Plain words, no jargon."),
  narrative: z
    .string()
    .describe("2-4 plain-language sentences, first person, explaining what this article did and how it used my work and why that matters. No jargon, no abbreviations without explanation. Do not say how many times or in which sections it cites my work: the letter adds that itself."),
  excerpt: z.string().describe("One or two consecutive sentences copied word for word from the article where it discusses my work, or empty."),
  excerpt_emphasis: z.array(z.string()).describe("A few words inside the excerpt to emphasise."),
  is_review: z.boolean().describe("True if this article is a review of the field."),
  topic_keyword: z.string().describe("If it is a review: the 2-5 word topic it reviews, usable as a PubMed search (e.g. 'nuclear mechanobiology'); else empty."),
});

const SYSTEM = `You read a scientific article that cites the petitioner's paper, for an EB-1A petition. Take your time and read the whole article.
- Find every place the petitioner's paper is cited (its reference number or author-year form) and count them. Note the sections.
- Explain how the article used the petitioner's work, in plain language a non-scientist officer understands.
- Copy the excerpt exactly as printed. Never invent or exaggerate; if the article only mentions the work in passing, say so with a low relevance.`;

async function downloadPdf(url: string): Promise<Uint8Array | null> {
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(40_000), redirect: "follow", headers: { "User-Agent": "Elpis/1.0 (petition builder; open-access full text)" } });

    if (!response.ok) return null;

    const bytes = new Uint8Array(await response.arrayBuffer());

    return new TextDecoder().decode(bytes.subarray(0, 5)) === "%PDF-" && bytes.byteLength <= serverEnv.maxEvidenceBytes ? bytes : null;
  } catch {
    return null;
  }
}

function readIndex(raw: string | undefined): CitingWork[] {
  try {
    return raw ? (JSON.parse(raw) as CitingWork[]) : [];
  } catch {
    return [];
  }
}

export async function runCitationsJob(ctx: JobContext): Promise<void> {
  const rows = await listRows(ctx.db, ctx.petitionId);
  const pubs = [...publicationIndex(rows.filter((row) => row.tableKey === "publications")).values()].filter((pub) => pub.pmid);
  const stored = (await getInputs(ctx.db, ctx.petitionId))[CITATION_INDEX_KEY] ?? {};
  const index = { ...stored };

  ctx.setTotal(pubs.length + 5);

  // First, papers read in earlier runs (filed in full before excerpts): excerpt them now.
  if (!ctx.isFinished("excerpts") && !ctx.outOfTime()) {
    const count = await excerptEarlierReadings(ctx);
    await ctx.finish("excerpts", count > 0 ? `Filed ${count} citing paper${count === 1 ? "" : "s"} as excerpts (first page, the citing passage and the reference entry); the full articles stay in the library.` : undefined);
  }


  // 1. Collect every citing paper of every publication.
  for (const pub of pubs) {
    const key = `collect:${pub.rowId}`;

    if (ctx.isFinished(key)) continue;
    if (ctx.outOfTime()) return;

    await ctx.progress(`Collecting the papers that cite your paper in ${pub.journal} (${pub.year})…`);
    const works = await collectCiting(pub);
    index[pub.rowId] = JSON.stringify(works);
    await setInputs(ctx.db, ctx.petitionId, CITATION_INDEX_KEY, index);
    await ctx.finish(key, `${pub.journal} (${pub.year}): ${works.length} citing paper${works.length === 1 ? "" : "s"} found (OpenAlex, Europe PMC, Semantic Scholar).`);
  }

  const all = pubs.flatMap((pub) => readIndex(index[pub.rowId]));

  // 2. Citation history (IV.B2): totals, the printout and the map's data.
  if (!ctx.isFinished("history")) {
    if (ctx.outOfTime()) return;

    const totals = citationTotals(all);
    const inputs = (await getInputs(ctx.db, ctx.petitionId)).major_significance ?? {};
    const signature = `${totals.citations}|${totals.citingWorks}|${totals.institutions.size}|${totals.countries.size}`;
    let evidence = inputs.openalex_evidence ?? "";

    if (!evidence || inputs.openalex_signature !== signature) {
      const bytes = await reportPdf({
        title: "Citation analysis of my publications",
        source: "OpenAlex, Europe PMC and Semantic Scholar citation indexes",
        queries: pubs.map((pub) => `https://api.openalex.org/works?filter=cites:<work for PMID ${pub.pmid}>`),
        retrievedAt: new Date().toISOString(),
        sections: [
          { heading: "Totals", lines: [`Citations: ${totals.citations}`, `Citing papers: ${totals.citingWorks}`, `Institutions: ${totals.institutions.size}`, `Countries and territories: ${totals.countries.size}`, `Continents: ${totals.continents.join(", ")}`, `Research fields: ${totals.fields.length}`, `Funding agencies: ${totals.funders.length}`] },
          { heading: "Citing papers by country", lines: [...totals.countries.entries()].sort((a, b) => b[1] - a[1]).map(([code, count]) => `${code}: ${count}`) },
          { heading: "Citing institutions (most frequent first)", lines: [...totals.institutions.entries()].sort((a, b) => b[1] - a[1]).slice(0, 150).map(([name, count]) => `${name}: ${count}`) },
          { heading: "Research fields", lines: totals.fields },
          { heading: "Funding agencies", lines: totals.funders.slice(0, 150) },
        ],
      });
      const item = await storeGeneratedPdf(ctx.db, {
        petitionId: ctx.petitionId,
        bytes,
        title: "Citation analysis of my publications (OpenAlex)",
        criterionKeys: ["major_significance", "major_significance:openalex_evidence"],
        researchMeta: { sourceUrl: "https://openalex.org", resolvedDomain: "openalex.org", officialDomainVerified: true, retrievedAt: new Date().toISOString(), quote: "", emphasisPhrase: null, query: null },
      });
      evidence = item.id;
    }

    await setInputs(ctx.db, ctx.petitionId, "major_significance", {
      ...inputs,
      openalex_total: String(totals.citations),
      openalex_citing_works: String(totals.citingWorks),
      openalex_evidence: evidence,
      openalex_signature: signature,
      citing_institutes: String(totals.institutions.size),
      citing_countries: String(totals.countries.size),
      citing_continents: totals.continents.join(", "),
      citing_fields: String(totals.fields.length),
      citing_funders: String(totals.funders.length),
      // "; " separates names that themselves contain commas ("University of California, San Diego").
      notable_institutions: totals.notable.join("; "),
      citing_country_counts: JSON.stringify([...totals.countries.entries()].map(([code, count]) => ({ code, count }))),
    });
    if (totals.citations > 0 && totals.countries.size === 0) {
      // OpenAlex gave no affiliations (unreachable, or its free daily budget is used up).
      await ctx.finish(
        "history",
        `Citation history: ${totals.citations} citations counted, but OpenAlex did not return the citing researchers' institutions and countries (it may be unreachable or its free daily budget used up; set OPENALEX_API_KEY). Run this section again later.`,
        true,
      );
    } else {
      await ctx.finish("history", `Citation history: ${totals.citations} citations from ${totals.institutions.size} institutions in ${totals.countries.size} countries (${totals.continents.length} continents).`);
    }
  }

  // 2b. RCR evidence (IV.B7): the iCite record of every paper, as a dated printout.
  if (!ctx.isFinished("icite")) {
    if (ctx.outOfTime()) return;

    const records = await fetchIcite(pubs.map((pub) => pub.pmid!)).catch(() => null);

    if (records && records.size > 0) {
      const inputs = (await getInputs(ctx.db, ctx.petitionId)).major_significance ?? {};
      const lines = pubs
        .map((pub) => ({ pub, record: records.get(pub.pmid!) }))
        .filter((entry) => entry.record)
        .map(({ pub, record }) => `PMID ${pub.pmid} · ${pub.journal} (${pub.year}) · RCR ${record!.rcr === null ? "not yet available" : record!.rcr.toFixed(2)} · ${record!.citations ?? 0} citations`);
      const signature = lines.join("|");

      if (!inputs.icite_evidence || inputs.icite_signature !== signature) {
        const query = `https://icite.od.nih.gov/api/pubs?pmids=${pubs.map((pub) => pub.pmid).join(",")}`;
        const bytes = await reportPdf({
          title: "Relative Citation Ratio (RCR) of my publications",
          source: "NIH Office of Portfolio Analysis, iCite",
          queries: [query],
          retrievedAt: new Date().toISOString(),
          sections: [
            { heading: "Publications", lines },
            { heading: "About the RCR", lines: ["The Relative Citation Ratio compares an article's citations with those of NIH-funded articles in the same field; a value above 1.0 means it is cited more than the benchmark."] },
          ],
        });
        const item = await storeGeneratedPdf(ctx.db, {
          petitionId: ctx.petitionId,
          bytes,
          title: "NIH iCite - Relative Citation Ratio of my publications",
          criterionKeys: ["major_significance", "major_significance:icite_evidence"],
          researchMeta: { sourceUrl: "https://icite.od.nih.gov", resolvedDomain: "icite.od.nih.gov", officialDomainVerified: true, retrievedAt: new Date().toISOString(), quote: "", emphasisPhrase: null, query },
        });
        await setInputs(ctx.db, ctx.petitionId, "major_significance", { ...inputs, icite_evidence: item.id, icite_signature: signature });
      }

      await ctx.finish("icite", `RCR: filed the NIH iCite record of ${lines.length} paper${lines.length === 1 ? "" : "s"}.`);
    }
    // iCite unreachable: left unfinished, so the next run tries again.
  }

  // 2c. Citation percentiles (VI.E): OpenAlex's field- and year-normalized
  // percentile of every paper, filed as a dated printout.
  if (!ctx.isFinished("percentiles")) {
    if (ctx.outOfTime()) return;

    const values = new Map<string, number>();

    for (let start = 0; start < pubs.length; start += 50) {
      const batch = pubs.slice(start, start + 50);
      const page = await getJson(openAlex("works", { filter: `pmid:${batch.map((pub) => pub.pmid).join("|")}`, "per-page": "50", select: "ids,citation_normalized_percentile" }));

      for (const work of arr(page?.results)) {
        const pmid = str((work.ids as Json | undefined)?.pmid).replace(/\D+/g, "");
        const value = (work.citation_normalized_percentile as Json | undefined)?.value;

        if (pmid && typeof value === "number" && value > 0) values.set(pmid, Math.min(99, Math.floor(value * 100)));
      }
    }

    if (values.size > 0) {
      const metrics = (await listRows(ctx.db, ctx.petitionId)).filter((row) => row.tableKey === "publication_metrics");

      for (const pub of pubs) {
        const percentile = values.get(pub.pmid!);
        const existing = metrics.find((row) => row.values.pub_row_id === pub.rowId);

        if (percentile === undefined || existing?.values.beamplot_percentile === String(percentile)) continue;

        await saveRow(ctx.db, ctx.petitionId, ctx.userId, {
          rowId: existing?.id,
          criterionKey: "authorship",
          tableKey: "publication_metrics",
          values: { ...(existing?.values ?? {}), pub_row_id: pub.rowId, beamplot_percentile: String(percentile), percentile_source: "openalex" },
          evidenceItemIds: existing?.evidenceItemIds ?? [],
        });
      }

      const lines = pubs
        .filter((pub) => values.has(pub.pmid!))
        .map((pub) => `PMID ${pub.pmid} · ${pub.journal} (${pub.year}) · ${pub.title} · citation percentile ${values.get(pub.pmid!)}`);
      const signature = lines.join("|");
      const top = (await getInputs(ctx.db, ctx.petitionId)).top_of_field ?? {};

      if (!top.beamplot_evidence || top.percentile_signature !== signature) {
        const retrievedAt = new Date().toISOString();
        const bytes = await reportPdf({
          title: "Citation percentiles of my publications",
          source: "OpenAlex citation_normalized_percentile: each paper's citations compared with papers of the same field and publication year",
          queries: [`https://api.openalex.org/works?filter=pmid:${pubs.map((pub) => pub.pmid).join("|")}&select=ids,citation_normalized_percentile`],
          retrievedAt,
          sections: [{ heading: "Publications", lines }],
        });
        const item = await storeGeneratedPdf(ctx.db, {
          petitionId: ctx.petitionId,
          bytes,
          title: "Citation percentiles of my publications (OpenAlex)",
          criterionKeys: ["top_of_field", "top_of_field:beamplot_evidence"],
          researchMeta: { sourceUrl: "https://openalex.org", resolvedDomain: "openalex.org", officialDomainVerified: true, retrievedAt, quote: "", emphasisPhrase: null, query: null },
        });
        await setInputs(ctx.db, ctx.petitionId, "top_of_field", { ...top, beamplot_evidence: item.id, percentile_signature: signature });
      }
    }

    await ctx.finish("percentiles", values.size > 0 ? `Citation percentiles of ${values.size} paper${values.size === 1 ? "" : "s"} (OpenAlex) filed.` : undefined);
  }

  // 3. A diverse, prestigious shortlist across the papers.
  const candidates: CitingCandidate[] = all
    .filter((work) => work.title && work.year)
    .map((work) => ({
      key: `${work.pubRowId}|${work.key}`,
      pubRowId: work.pubRowId,
      year: work.year,
      countries: work.countries,
      institutions: work.institutions,
      journalScore: work.journalScore,
      hasFullText: Boolean(work.pdfUrl || work.pmcid),
      isReview: work.type === "review",
    }));
  const shortlist = shortlistCitations(candidates, { size: 25 });

  index.shortlist = JSON.stringify(shortlist.map((candidate) => candidate.key));
  await setInputs(ctx.db, ctx.petitionId, CITATION_INDEX_KEY, index);

  if (!ctx.isFinished("shortlist")) {
    const countries = new Set(shortlist.flatMap((candidate) => candidate.countries));
    await ctx.finish("shortlist", `Shortlisted ${shortlist.length} citing papers from ${countries.size} countries for your petition.`);
  }

  // 4. Read each shortlisted paper in full and record how it used the work.
  const byKey = new Map(all.map((work) => [`${work.pubRowId}|${work.key}`, work]));
  const pubsById = new Map(pubs.map((pub) => [pub.rowId, pub]));

  // Without Claude: the citing sentences Semantic Scholar publishes, checked
  // against each paper's own PDF. With Claude, each paper is read in full.
  if (!researchEnabled()) {
    if (!(await readFromOpenCitations(ctx, shortlist, byKey, pubsById))) return;
  }

  if (researchEnabled()) {
    let existing = (await listRows(ctx.db, ctx.petitionId)).filter((row) => row.tableKey === "citing_works");
    const liveEvidence = new Set((await listEvidence(ctx.db, ctx.petitionId)).filter((item) => item.deletedAt === null).map((item) => item.id));
    const notCiting = new Set<string>(parseKeys(index.not_citing));
    ctx.setTotal(pubs.length + 3 + shortlist.length);

    for (const candidate of shortlist) {
      const key = `read:${candidate.key}`;

      if (ctx.isFinished(key)) continue;
      if (ctx.outOfTime()) return;

      const work = byKey.get(candidate.key);
      const pub = work ? pubsById.get(work.pubRowId) : undefined;

      if (!work || !pub) {
        await ctx.finish(key);
        continue;
      }

      // Read before (an earlier run, or a fresh run of this one): keep that
      // reading and its exhibit instead of sending the PDF to Claude again.
      // The same article can come keyed by PMID (Europe PMC) or by DOI (OpenAlex).
      const same = (row: (typeof existing)[number]) => row.values.pub_row_id === pub.rowId && sameCitingWork(row.values, work);
      const done = existing.find((row) => same(row) && row.values.narrative?.trim() && row.evidenceItemIds.length > 0);

      if (done && liveEvidence.has(done.evidenceItemIds[0]!)) {
        await ctx.finish(key, `${done.values.commentary || work.title.slice(0, 80)} (read earlier; kept).`);
        continue;
      }

      if (notCiting.has(candidate.key)) {
        await ctx.finish(key, `“${work.title.slice(0, 80)}” does not really cite your paper (checked earlier), so it was left out.`);
        continue;
      }

      await ctx.progress(`Reading “${work.title.slice(0, 80)}”…`);

      let bytes: Uint8Array | null = null;

      if (work.pmid) {
        const found = await findOpenAccessPdf(work.pmid, work.pmcid);
        bytes = found.bytes ?? null;
      }

      if (!bytes && work.pdfUrl) bytes = await downloadPdf(work.pdfUrl);

      if (!bytes) {
        await ctx.finish(key, `“${work.title.slice(0, 80)}”: no open full text, so it was left out.`);
        continue;
      }

      const read = await readPdfWithClaude(
        bytes,
        SYSTEM,
        `The petitioner's paper: "${pub.title}" (${pub.journal}, ${pub.year}${pub.pmid ? `, PMID ${pub.pmid}` : ""}).\nThe citing researchers' institutions: ${work.institutions.slice(0, 6).join("; ") || "unknown"}; countries: ${work.countries.join(", ") || "unknown"}.\nRead this citing article and report how it cites and uses the petitioner's paper.`,
        Reading,
      );

      if (!read.cites_the_paper) {
        notCiting.add(candidate.key);
        index.not_citing = JSON.stringify([...notCiting]);
        await setInputs(ctx.db, ctx.petitionId, CITATION_INDEX_KEY, index);
        await ctx.finish(key, `“${work.title.slice(0, 80)}” does not really cite your paper, so it was left out.`);
        continue;
      }

      const prestige = prestigeOf(work.institutions);
      const text = await extractPdfText(bytes).catch(() => "");
      const excerpt = read.excerpt.trim() && quoteOnPage(read.excerpt, text) ? read.excerpt.trim() : "";
      const meta = {
        sourceUrl: work.doi ? `https://doi.org/${work.doi}` : work.pdfUrl,
        resolvedDomain: "doi.org",
        officialDomainVerified: true,
        retrievedAt: new Date().toISOString(),
        quote: "",
        emphasisPhrase: null,
        query: null,
      };
      const filed = await fileCitingPdf(ctx, bytes, read.one_liner, meta, { quote: excerpt, title: pub.title });
      const item = filed.exhibit;
      const previous = existing.find(same);
      const saved = await saveRow(ctx.db, ctx.petitionId, ctx.userId, {
        rowId: previous?.id,
        criterionKey: "major_significance",
        tableKey: "citing_works",
        values: {
          pub_row_id: pub.rowId,
          commentary: read.one_liner.trim(),
          excerpt,
          excerpt_emphasis: read.excerpt_emphasis.filter((word) => excerpt.toLowerCase().includes(word.toLowerCase())).join(" | "),
          narrative: read.narrative.trim(),
          times_cited: String(Math.max(0, Math.round(read.times_cited))),
          sections: read.sections.join(", "),
          how_used: read.how_used,
          relevance: String(Math.max(1, Math.min(5, Math.round(read.relevance)))),
          is_review: read.is_review ? "yes" : "",
          topic_keyword: read.topic_keyword.trim(),
          references_count: String(work.referencesCount || ""),
          citing_key: work.key,
          citing_title: work.title,
          citing_journal: work.journal,
          citing_year: String(work.year || ""),
          citing_doi: work.doi,
          affiliations: work.institutions.slice(0, 8).join("; "),
          countries: work.countries.join(", "),
          prestige: prestige?.name ?? "",
          featured: previous?.values.featured ?? "",
          source: "elpis",
          full_text_evidence: filed.fullTextId,
          excerpt_checked: "yes",
        },
        evidenceItemIds: [item.id],
      });
      existing = [...existing.filter((row) => row.id !== saved.id), saved];
      await ctx.finish(key, `${read.one_liner.trim()} (cited ${read.times_cited} time${read.times_cited === 1 ? "" : "s"}).`);
    }

  }

  // One row per citing article (earlier runs may have filed it under another key).
  if (!ctx.isFinished("dedupe") && !ctx.outOfTime()) {
    const rows = (await listRows(ctx.db, ctx.petitionId)).filter((row) => row.tableKey === "citing_works" && row.values.source === "elpis");
    const kept: typeof rows = [];
    let removed = 0;

    // Prefer the fuller row: with a DOI and affiliations, then the newest.
    for (const row of [...rows].sort((a, b) => Number(Boolean(b.values.citing_doi && b.values.affiliations)) - Number(Boolean(a.values.citing_doi && a.values.affiliations)))) {
      if (kept.some((other) => other.values.pub_row_id === row.values.pub_row_id && sameCitingWork(other.values, { key: row.values.citing_key ?? "", doi: row.values.citing_doi ?? "", title: row.values.citing_title ?? "" }))) {
        await deleteRow(ctx.db, row.id);
        removed += 1;
      } else {
        kept.push(row);
      }
    }

    await ctx.finish("dedupe", removed > 0 ? `Merged ${removed} citing article${removed === 1 ? "" : "s"} listed twice.` : undefined);
  }

  // 5. The 2-3 most telling become worked examples.
  if (!ctx.isFinished("featured") && !ctx.outOfTime()) {
    const read = (await listRows(ctx.db, ctx.petitionId)).filter((row) => row.tableKey === "citing_works" && row.values.source === "elpis");
    const picks = new Set(
      featuredCitations(
        read.map((row) => ({
          key: row.id,
          timesCited: Number(row.values.times_cited) || 0,
          sections: (row.values.sections ?? "").split(",").map((part) => part.trim()).filter(Boolean),
          relevance: Number(row.values.relevance) || 1,
          hasExcerpt: (row.values.excerpt_verification ?? "") === "verified",
        })),
      ).map((use) => use.key),
    );

    for (const row of read) {
      const featured = picks.has(row.id) ? "yes" : "";

      if ((row.values.featured ?? "") !== featured) {
        await saveRow(ctx.db, ctx.petitionId, ctx.userId, { rowId: row.id, criterionKey: row.criterionKey, tableKey: row.tableKey, values: { ...row.values, featured }, evidenceItemIds: row.evidenceItemIds });
      }
    }

    await ctx.finish("featured", `Chose ${picks.size} citing paper${picks.size === 1 ? "" : "s"} as worked examples (cited most often, in the parts of the paper that matter).`);
  }

  // 6. Selective recognition: reviews that chose the work among the few they discuss.
  if (!ctx.isFinished("selective") && !ctx.outOfTime()) {
    const reviews = (await listRows(ctx.db, ctx.petitionId))
      .filter((row) => row.tableKey === "citing_works" && row.values.is_review === "yes" && row.values.topic_keyword && Number(row.values.references_count) > 0)
      .sort((a, b) => Number(b.values.relevance) - Number(a.values.relevance))
      .slice(0, 2);
    const recognitions = (await listRows(ctx.db, ctx.petitionId)).filter((row) => row.tableKey === "selective_recognitions");

    for (const review of reviews) {
      const keyword = review.values.topic_keyword!;
      const search = await getJson(`https://eutils.ncbi.nlm.nih.gov/entrez/eutils/esearch.fcgi?db=pubmed&retmode=json&retmax=0&term=${encodeURIComponent(keyword)}`);
      const count = Number((search?.esearchresult as Json | undefined)?.count) || 0;
      const selected = Number(review.values.references_count) || 0;

      if (!count || count <= selected) continue;

      const page = await captureAsExhibit(ctx.db, ctx.petitionId, {
        url: `https://pubmed.ncbi.nlm.nih.gov/?term=${encodeURIComponent(keyword)}`,
        title: `Number of results retrieved for the search word "${keyword}" in PubMed`,
        tags: ["major_significance", "major_significance:selective_recognitions"],
        mustContain: [],
      });
      const searchEvidence =
        page.status === "ok"
          ? page.item.id
          : (
              await storeGeneratedPdf(ctx.db, {
                petitionId: ctx.petitionId,
                bytes: await reportPdf({
                  title: `PubMed search: "${keyword}"`,
                  source: "PubMed (NCBI E-utilities)",
                  queries: [`https://pubmed.ncbi.nlm.nih.gov/?term=${encodeURIComponent(keyword)}`],
                  retrievedAt: new Date().toISOString(),
                  sections: [{ heading: "Result", lines: [`${count.toLocaleString("en-US")} results`] }],
                }),
                title: `Number of results retrieved for the search word "${keyword}" in PubMed`,
                criterionKeys: ["major_significance", "major_significance:selective_recognitions"],
                researchMeta: { sourceUrl: `https://pubmed.ncbi.nlm.nih.gov/?term=${encodeURIComponent(keyword)}`, resolvedDomain: "pubmed.ncbi.nlm.nih.gov", officialDomainVerified: true, retrievedAt: new Date().toISOString(), quote: "", emphasisPhrase: null, query: keyword },
              })
            ).id;
      const previous = recognitions.find((row) => row.values.citing_key === review.values.citing_key);

      await saveRow(ctx.db, ctx.petitionId, ctx.userId, {
        rowId: previous?.id,
        criterionKey: "major_significance",
        tableKey: "selective_recognitions",
        values: {
          pub_row_id: review.values.pub_row_id ?? "",
          keyword,
          results_count: String(count),
          search_evidence: searchEvidence,
          authors: review.values.prestige ? `researchers at ${review.values.prestige}` : `the authors of a review in ${review.values.citing_journal}`,
          selected_count: String(selected),
          quote: review.values.excerpt ?? "",
          quote_emphasis: review.values.excerpt_emphasis ?? "",
          highlight_evidence: review.evidenceItemIds[0] ?? "",
          citing_key: review.values.citing_key ?? "",
          source: "elpis",
        },
        evidenceItemIds: [],
      }).catch((error) => console.warn("[citations] selective recognition row not saved:", error instanceof Error ? error.message : error));
    }

    await ctx.finish("selective", reviews.length > 0 ? `Found ${reviews.length} review${reviews.length === 1 ? "" : "s"} that chose your paper among the few studies they discuss.` : "No review article chose your paper among a small set yet.");
  }

}

function parseKeys(raw: string | undefined): string[] {
  try {
    const parsed = JSON.parse(raw ?? "[]") as unknown;

    return Array.isArray(parsed) ? parsed.filter((entry): entry is string => typeof entry === "string") : [];
  } catch {
    return [];
  }
}

const CITING_TAGS = ["major_significance", "major_significance:citing_works"];
/** Full articles kept for reference, not cited in the letter. */
const FULL_TEXT_TAG = "library:citing_full_text";

/**
 * File a citing paper: the exhibit is an excerpt (first page, the citing
 * passage highlighted, the reference entry highlighted) when those pages can
 * be located, and the whole article is kept in the library; otherwise the
 * whole article is the exhibit.
 */
async function fileCitingPdf(
  ctx: JobContext,
  bytes: Uint8Array,
  title: string,
  meta: Parameters<typeof storeGeneratedPdf>[1]["researchMeta"],
  target: { quote: string; title: string },
): Promise<{ exhibit: { id: string }; fullTextId: string }> {
  const excerpt = await excerptCitingPdf(bytes, target).catch(() => null);

  if (!excerpt) {
    return { exhibit: await storeGeneratedPdf(ctx.db, { petitionId: ctx.petitionId, bytes, title: title.slice(0, 240), criterionKeys: CITING_TAGS, researchMeta: meta }), fullTextId: "" };
  }

  const full = await storeGeneratedPdf(ctx.db, { petitionId: ctx.petitionId, bytes, title: `Full article: ${title}`.slice(0, 240), criterionKeys: [FULL_TEXT_TAG], researchMeta: meta });
  const exhibit = await storeGeneratedPdf(ctx.db, {
    petitionId: ctx.petitionId,
    bytes: excerpt.bytes,
    title: title.slice(0, 240),
    criterionKeys: CITING_TAGS,
    researchMeta: { ...meta, quote: target.quote, emphasisPhrase: excerptLabel(excerpt) },
  });

  return { exhibit, fullTextId: full.id };
}

export async function excerptEarlierReadings(ctx: Pick<JobContext, "db" | "petitionId" | "userId" | "outOfTime" | "progress">): Promise<number> {
  const rows = (await listRows(ctx.db, ctx.petitionId)).filter((row) => row.tableKey === "citing_works" && row.values.source === "elpis" && !row.values.excerpt_checked && row.evidenceItemIds.length > 0);
  const evidence = await listEvidence(ctx.db, ctx.petitionId);
  const pubs = publicationIndex((await listRows(ctx.db, ctx.petitionId)).filter((row) => row.tableKey === "publications"));
  let count = 0;

  for (const row of rows) {
    if (ctx.outOfTime()) break;

    const id = row.evidenceItemIds[0]!;
    const item = evidence.find((entry) => entry.id === id && entry.deletedAt === null);
    const bytes = item ? await evidenceBytes(ctx.db, ctx.petitionId, id).catch(() => null) : null;
    const pub = pubs.get(row.values.pub_row_id ?? "");
    const excerpt = bytes && pub ? await excerptCitingPdf(bytes, { quote: row.values.excerpt ?? "", title: pub.title }).catch(() => null) : null;

    if (item && excerpt) {
      await ctx.progress(`Excerpting “${(row.values.citing_title ?? "").slice(0, 70)}”…`);
      const exhibit = await storeGeneratedPdf(ctx.db, {
        petitionId: ctx.petitionId,
        bytes: excerpt.bytes,
        title: item.title,
        criterionKeys: item.criterionKeys,
        researchMeta: { ...(item.researchMeta ?? { sourceUrl: "", resolvedDomain: "", officialDomainVerified: false, retrievedAt: new Date().toISOString(), query: null }), quote: row.values.excerpt ?? "", emphasisPhrase: excerptLabel(excerpt) },
      });
      await linkEvidenceCriteria(ctx.db, item.id, [FULL_TEXT_TAG]);
      await renameEvidence(ctx.db, item.id, `Full article: ${item.title}`.slice(0, 240));
      await saveRow(ctx.db, ctx.petitionId, ctx.userId, {
        rowId: row.id,
        criterionKey: row.criterionKey,
        tableKey: "citing_works",
        values: { ...row.values, full_text_evidence: item.id, excerpt_checked: "yes" },
        evidenceItemIds: [exhibit.id, ...row.evidenceItemIds.slice(1)],
      });
      count += 1;
    } else if (item) {
      await saveRow(ctx.db, ctx.petitionId, ctx.userId, { rowId: row.id, criterionKey: row.criterionKey, tableKey: "citing_works", values: { ...row.values, excerpt_checked: "full" }, evidenceItemIds: row.evidenceItemIds });
    }
  }

  return count;
}

/** The same citing article, whether keyed by PMID or DOI: same key, same DOI, or the same title. */
export function sameCitingWork(values: Record<string, string | undefined>, work: { key: string; doi: string; title: string }): boolean {
  const title = (text: string) => normalizeText(text).slice(0, 120);

  if (values.citing_key && values.citing_key === work.key) return true;
  if (work.doi && values.citing_doi && values.citing_doi.toLowerCase() === work.doi.toLowerCase()) return true;

  return Boolean(work.title.trim()) && title(values.citing_title ?? "") === title(work.title) && title(work.title).length >= 20;
}

/** Titles arrive with markup, sometimes escaped twice ("LAG-3&lt;sup&gt;+&lt;/sup&gt;"). */
function plainTitle(title: string): string {
  return stripTags(decodeEntities(stripTags(decodeEntities(title)))).replace(/\s+/g, " ").trim();
}

/**
 * Without Claude: file each shortlisted citing paper from open data. Semantic
 * Scholar gives the sentences where it cites the petitioner's paper and why
 * (methods, results, background); a sentence is quoted only when it is found
 * word for word in the paper's own open-access PDF, which becomes the exhibit.
 * Returns false when the batch ran out of time.
 */
async function readFromOpenCitations(
  ctx: JobContext,
  shortlist: CitingCandidate[],
  byKey: Map<string, CitingWork>,
  pubsById: Map<string, PublicationRef>,
): Promise<boolean> {
  const s2Key = process.env.SEMANTIC_SCHOLAR_API_KEY ?? "";
  const citationsOf = new Map<string, OpenCitation[]>();
  let existing = (await listRows(ctx.db, ctx.petitionId)).filter((row) => row.tableKey === "citing_works");
  const liveEvidence = new Set((await listEvidence(ctx.db, ctx.petitionId)).filter((item) => item.deletedAt === null).map((item) => item.id));

  // Collect, history, iCite, percentiles, shortlist, then each paper, then the note, dedupe, featured, selective.
  ctx.setTotal(pubsById.size + 5 + shortlist.length + 4);

  for (const candidate of shortlist) {
    const key = `open:${candidate.key}`;

    if (ctx.isFinished(key)) continue;
    if (ctx.outOfTime()) return false;

    const work = byKey.get(candidate.key);
    const pub = work ? pubsById.get(work.pubRowId) : undefined;

    if (!work || !pub?.pmid) {
      await ctx.finish(key);
      continue;
    }

    const same = (row: (typeof existing)[number]) => row.values.pub_row_id === pub.rowId && sameCitingWork(row.values, work);
    const done = existing.find((row) => same(row) && row.evidenceItemIds.length > 0 && liveEvidence.has(row.evidenceItemIds[0]!));

    if (done) {
      await ctx.finish(key);
      continue;
    }

    if (!citationsOf.has(pub.pmid)) {
      const all: OpenCitation[] = [];

      // Every citation, a page of 1,000 at a time (a famous paper has thousands).
      for (let offset = 0; offset < 9000; offset += 1000) {
        const data = await getJson(
          `https://api.semanticscholar.org/graph/v1/paper/PMID:${pub.pmid}/citations?fields=title,externalIds,contexts,intents,isInfluential&limit=1000&offset=${offset}`,
          s2Key ? { "x-api-key": s2Key } : {},
        );
        const page = parseOpenCitations(data);

        all.push(...page);

        if (page.length < 1000 || typeof data?.next !== "number") break;
      }

      citationsOf.set(pub.pmid, all);
    }

    const open = findOpenCitation(citationsOf.get(pub.pmid) ?? [], work);

    if (!open || open.contexts.length === 0) {
      await ctx.finish(key, `“${work.title.slice(0, 80)}”: no citing sentence in the open data, so it was left out.`);
      continue;
    }

    await ctx.progress(`Checking how “${work.title.slice(0, 80)}” cites your work…`);
    let bytes: Uint8Array | null = null;

    if (work.pmid) bytes = (await findOpenAccessPdf(work.pmid, work.pmcid)).bytes ?? null;
    if (!bytes && work.pdfUrl) bytes = await downloadPdf(work.pdfUrl);

    if (!bytes) {
      await ctx.finish(key, `“${work.title.slice(0, 80)}”: no open full text, so it was left out.`);
      continue;
    }

    const text = await extractPdfText(bytes).catch(() => "");
    const excerpt = pickExcerpt(open.contexts, (sentence) => Boolean(text) && quoteOnPage(sentence, text));
    const prestige = prestigeOf(work.institutions);
    const countries = work.countries.map((code) => countryFromIso(code) || code);
    const reading = openReading({
      who: whoPhrase(prestige?.name ?? "", work.institutions, countries),
      intents: open.intents,
      influential: open.influential,
      timesCited: open.contexts.length,
      citing: { title: work.title, journal: work.journal, year: work.year },
      mine: { title: pub.title },
    });
    const meta = {
      sourceUrl: work.doi ? `https://doi.org/${work.doi}` : work.pdfUrl,
      resolvedDomain: "doi.org",
      officialDomainVerified: true,
      retrievedAt: new Date().toISOString(),
      quote: "",
      emphasisPhrase: null,
      query: null,
    };
    const stored = await fileCitingPdf(ctx, bytes, reading.commentary, meta, { quote: excerpt, title: pub.title });
    const previous = existing.find(same);
    const saved = await saveRow(ctx.db, ctx.petitionId, ctx.userId, {
      rowId: previous?.id,
      criterionKey: "major_significance",
      tableKey: "citing_works",
      values: {
        pub_row_id: pub.rowId,
        commentary: reading.commentary,
        excerpt,
        excerpt_emphasis: "",
        narrative: reading.narrative,
        times_cited: String(open.contexts.length),
        sections: "",
        how_used: reading.howUsed,
        relevance: String(reading.relevance),
        is_review: work.type === "review" ? "yes" : "",
        topic_keyword: work.type === "review" ? (work.topic ?? "") : "",
        references_count: String(work.referencesCount || ""),
        citing_key: work.key,
        citing_title: work.title,
        citing_journal: work.journal,
        citing_year: String(work.year || ""),
        citing_doi: work.doi,
        affiliations: work.institutions.slice(0, 8).join("; "),
        countries: work.countries.join(", "),
        prestige: prestige?.name ?? "",
        featured: previous?.values.featured ?? "",
        source: "elpis",
        reading: "open_citations",
        full_text_evidence: stored.fullTextId,
        excerpt_checked: "yes",
      },
      evidenceItemIds: [stored.exhibit.id],
    }).catch((error) => {
      console.warn("[citations] open reading not saved:", error instanceof Error ? error.message : error);
      return null;
    });

    if (saved) existing = [...existing.filter((row) => row.id !== saved.id), saved];

    await ctx.finish(key, saved ? `${reading.commentary}.` : undefined);
  }

  if (!ctx.isFinished("open_note")) {
    await ctx.finish(
      "open_note",
      `Filed the citing papers from open citation data (the sentences that cite you, checked in each PDF). With Claude, Elpis also reads each paper in full for a plain-language account of how it used your work.`,
    );
  }

  return true;
}
