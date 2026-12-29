import "server-only";
import { deleteRow, getInputs, listRows, setInputs } from "@/lib/db/repository";
import { publicationIndex } from "@/lib/pipeline/views";
import { storeGeneratedPdf } from "@/lib/pipeline/store";
import { saveRow } from "@/lib/records/save-row";
import { fetchIcite } from "@/lib/metrics/providers";
import { normalizeText } from "@/lib/pipeline/text";
import { z } from "zod/v4";
import { captureAsExhibit, quoteOnPage, researchEnabled, webResearch } from "./agent";
import { arr, num, openAlexGet, str, type Json } from "./openalex";
import { reportPdf, type ReportSection } from "./report-pdf";
import { selectNobelPapers, type NobelCandidate } from "./nobel-select";
import type { JobContext } from "./jobs";

/**
 * IV.B12: the petitioner's most-cited paper against ten papers published the
 * same year by Nobel laureates (Physiology or Medicine, Chemistry), closest
 * to the petitioner's field. Citation counts come from Europe PMC ("Cited
 * by"), the same source for every paper; RCR from NIH iCite. Evidence: one
 * printout with each paper's Europe PMC "Cited by N articles" line
 * highlighted and the citing articles listed, plus the iCite RCR record.
 * Needs no Claude. Results only.
 */

export const NOBEL_INDEX_KEY = "nobel_index";
/** Laureate id -> OpenAlex author id ("" when none matched), kept across runs. */
export const NOBEL_AUTHORS_KEY = "nobel_authors";

interface Laureate {
  id: string;
  name: string;
  family: string;
  given: string;
  affiliations: string[];
}

interface ClientPaper {
  pubRowId: string;
  pmid: string;
  journal: string;
  year: number;
  citations: number;
  fieldId: string;
  field: string;
  subfieldId: string;
}

const EPMC = "https://www.ebi.ac.uk/europepmc/webservices/rest";

async function getJson(url: string): Promise<Json | null> {
  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(30_000) });

      if (response.status === 429 || response.status >= 500) {
        await new Promise((resolve) => setTimeout(resolve, 1500 * (attempt + 1)));
        continue;
      }

      return response.ok ? ((await response.json()) as Json) : null;
    } catch {
      await new Promise((resolve) => setTimeout(resolve, 1000));
    }
  }

  return null;
}

/** Europe PMC "Cited by" counts for PMIDs (one request per 50). */
export async function europePmcCounts(pmids: string[]): Promise<Map<string, { citations: number; title: string; journal: string; year: number }>> {
  const result = new Map<string, { citations: number; title: string; journal: string; year: number }>();
  const unique = [...new Set(pmids.filter((pmid) => /^\d+$/.test(pmid)))];

  for (let start = 0; start < unique.length; start += 50) {
    const batch = unique.slice(start, start + 50);
    const query = `(${batch.map((pmid) => `EXT_ID:${pmid}`).join(" OR ")}) AND SRC:MED`;
    const page = await getJson(`${EPMC}/search?${new URLSearchParams({ query, format: "json", resultType: "lite", pageSize: "100" })}`);

    for (const entry of arr((page?.resultList as Json | undefined)?.result)) {
      const pmid = str(entry.pmid);

      if (pmid) {
        result.set(pmid, { citations: num(entry.citedByCount), title: str(entry.title), journal: str(entry.journalTitle), year: Number(str(entry.pubYear)) || 0 });
      }
    }
  }

  return result;
}

/** The articles Europe PMC lists as citing a paper (for the printout). */
async function europePmcCiting(pmid: string): Promise<string[]> {
  const lines: string[] = [];

  for (let page = 1; page <= 10; page += 1) {
    const data = await getJson(`${EPMC}/MED/${pmid}/citations?${new URLSearchParams({ format: "json", pageSize: "1000", page: String(page) })}`);
    const list = arr((data?.citationList as Json | undefined)?.citation);

    list.forEach((entry) => {
      lines.push(`${lines.length + 1}. ${str(entry.authorString)} ${str(entry.title)} ${str(entry.journalAbbreviation)} ${str(entry.pubYear)}.`.replace(/\s+/g, " ").trim());
    });

    if (list.length < 1000) break;
  }

  return lines;
}

async function nobelLaureates(year: number): Promise<Laureate[]> {
  const result: Laureate[] = [];

  for (const category of ["med", "che"]) {
    const data = await getJson(`https://api.nobelprize.org/2.1/laureates?${new URLSearchParams({ nobelPrizeCategory: category, limit: "1000" })}`);

    for (const entry of arr(data?.laureates)) {
      const name = str((entry.knownName as Json | undefined)?.en) || str((entry.fullName as Json | undefined)?.en);
      const born = Number(str((entry.birth as Json | undefined)?.date).slice(0, 4)) || 0;
      const died = Number(str((entry.death as Json | undefined)?.date).slice(0, 4)) || 0;

      // Active researchers in the comparison year only.
      if (!name || !born || born > year - 25 || (died && died < year)) continue;

      result.push({
        id: str(entry.id),
        name,
        family: str((entry.familyName as Json | undefined)?.en),
        given: str((entry.givenName as Json | undefined)?.en),
        affiliations: arr(entry.nobelPrizes).flatMap((prize) => arr(prize.affiliations).map((affiliation) => str((affiliation.name as Json | undefined)?.en))).filter(Boolean),
      });
    }
  }

  return [...new Map(result.map((laureate) => [laureate.id, laureate])).values()];
}

const tokens = (value: string) => new Set(normalizeText(value).split(" ").filter((word) => word.length > 3 && !["university", "institute", "college", "school", "medical", "center", "centre", "research"].includes(word)));

/**
 * The laureate's OpenAlex author: a matching surname and first initial, a
 * body of work and citations only a laureate has, and (when possible) an
 * affiliation matching the Nobel record.
 */
async function laureateAuthor(laureate: Laureate): Promise<string | null> {
  const data = await openAlexGet("authors", { search: laureate.name, "per-page": "10", select: "id,display_name,cited_by_count,works_count,affiliations" });
  const family = normalizeText(laureate.family || laureate.name.split(" ").pop()!);
  const initial = normalizeText(laureate.given || laureate.name).charAt(0);
  const nobelWords = new Set(laureate.affiliations.flatMap((name) => [...tokens(name)]));
  const scored = arr(data?.results)
    .map((author) => {
      const name = normalizeText(str(author.display_name));
      const affiliationWords = arr(author.affiliations).flatMap((entry) => [...tokens(str((entry.institution as Json | undefined)?.display_name))]);

      return {
        id: str(author.id).replace("https://openalex.org/", ""),
        nameOk: name.split(" ").includes(family) && name.charAt(0) === initial,
        affiliationOk: nobelWords.size === 0 || affiliationWords.some((word) => nobelWords.has(word)),
        cited: num(author.cited_by_count),
        works: num(author.works_count),
      };
    })
    .filter((author) => author.nameOk && author.works >= 40 && author.cited >= 5000)
    .sort((a, b) => Number(b.affiliationOk) - Number(a.affiliationOk) || b.cited - a.cited);

  return scored[0]?.id ?? null;
}

async function clientPaper(pubs: { rowId: string; pmid: string; journal: string; year: string }[]): Promise<ClientPaper | null> {
  const counts = await europePmcCounts(pubs.map((pub) => pub.pmid));
  const ranked = pubs
    .map((pub) => ({ pub, count: counts.get(pub.pmid)?.citations ?? 0 }))
    .filter((entry) => entry.count > 0 && /^\d{4}$/.test(entry.pub.year))
    .sort((a, b) => b.count - a.count);
  const top = ranked[0];

  if (!top) return null;

  const work = await openAlexGet("works", { filter: `pmid:${top.pub.pmid}`, select: "primary_topic" });
  const topic = arr(work?.results)[0]?.primary_topic as Json | undefined;

  return {
    pubRowId: top.pub.rowId,
    pmid: top.pub.pmid,
    journal: top.pub.journal,
    year: Number(top.pub.year),
    citations: top.count,
    fieldId: str((topic?.field as Json | undefined)?.id),
    field: str((topic?.field as Json | undefined)?.display_name),
    subfieldId: str((topic?.subfield as Json | undefined)?.id),
  };
}

export async function runNobelJob(ctx: JobContext): Promise<void> {
  const rows = await listRows(ctx.db, ctx.petitionId);
  const pubs = [...publicationIndex(rows.filter((row) => row.tableKey === "publications")).values()].filter((pub) => pub.pmid);
  const index: Record<string, string> = { ...((await getInputs(ctx.db, ctx.petitionId))[NOBEL_INDEX_KEY] ?? {}) };
  const save = () => setInputs(ctx.db, ctx.petitionId, NOBEL_INDEX_KEY, index);

  if (pubs.length === 0) {
    ctx.setTotal(1);
    await ctx.finish("client", "Add your publications with PMIDs first.", true);
    return;
  }

  // 1. The petitioner's most-cited paper sets the year and field.
  if (!ctx.isFinished("client")) {
    await ctx.progress("Finding your most-cited paper…");
    const mine = await clientPaper(pubs);

    if (!mine) {
      ctx.setTotal(1);
      await ctx.finish("client", "None of your papers has a citation count in Europe PMC yet, so the Nobel comparison is left out.");
      return;
    }

    // A new paper or year starts the comparison over.
    const previous = index.client ? (JSON.parse(index.client) as ClientPaper) : null;

    if (!previous || previous.pmid !== mine.pmid || previous.year !== mine.year) {
      for (const key of Object.keys(index)) delete index[key];
    }

    index.client = JSON.stringify(mine);
    await save();
    await ctx.finish("client", `Your most-cited paper: ${mine.journal} (${mine.year}), cited by ${mine.citations} articles in Europe PMC.`);
  }

  const mine = JSON.parse(index.client!) as ClientPaper;

  // 2. Laureates active in that year.
  if (!index.laureates) {
    if (ctx.outOfTime()) return;
    await ctx.progress("Listing the Nobel laureates in Physiology or Medicine and Chemistry…");
    index.laureates = JSON.stringify(await nobelLaureates(mine.year));
    await save();
  }

  const laureates = JSON.parse(index.laureates) as Laureate[];

  ctx.setTotal(laureates.length + 3 + RATIONALE.length);

  // 3. Each laureate's papers from that year (OpenAlex), field-matched.
  for (const laureate of laureates) {
    const key = `laureate:${laureate.id}`;

    if (ctx.isFinished(key)) continue;
    if (ctx.outOfTime()) return;

    await ctx.progress(`Looking for ${mine.year} papers by ${laureate.name}…`);
    // A laureate's OpenAlex author is kept across runs (any year): half the OpenAlex calls on a re-run.
    const authors: Record<string, string> = JSON.parse((await getInputs(ctx.db, ctx.petitionId))[NOBEL_AUTHORS_KEY]?.map ?? "{}");
    const author = laureate.id in authors ? authors[laureate.id] || null : await laureateAuthor(laureate);

    if (!(laureate.id in authors)) {
      authors[laureate.id] = author ?? "";
      await setInputs(ctx.db, ctx.petitionId, NOBEL_AUTHORS_KEY, { map: JSON.stringify(authors) });
    }
    const papers: Omit<NobelCandidate, "citations">[] = [];

    if (author) {
      const data = await openAlexGet("works", {
        filter: `authorships.author.id:${author},publication_year:${mine.year},has_pmid:true,type:article`,
        "per-page": "50",
        select: "ids,title,primary_location,primary_topic",
      });

      for (const work of arr(data?.results)) {
        const pmid = str((work.ids as Json | undefined)?.pmid).replace(/\D+/g, "");
        const topic = work.primary_topic as Json | undefined;
        const fieldMatch = str((topic?.subfield as Json | undefined)?.id) === mine.subfieldId && mine.subfieldId ? 2 : str((topic?.field as Json | undefined)?.id) === mine.fieldId && mine.fieldId ? 1 : 0;

        if (pmid) {
          papers.push({
            laureateId: laureate.id,
            laureate: laureate.name,
            pmid,
            title: str(work.title),
            journal: str((((work.primary_location as Json | undefined)?.source as Json | undefined) ?? {}).display_name),
            fieldMatch,
          });
        }
      }
    }

    index[key] = JSON.stringify(papers);
    await save();
    await ctx.finish(key);
  }

  // 4. Europe PMC counts for every candidate, then the choice of ten.
  if (!ctx.isFinished("select")) {
    if (ctx.outOfTime()) return;
    await ctx.progress("Counting the citations of the laureates' papers in Europe PMC…");
    const candidates = laureates.flatMap((laureate) => JSON.parse(index[`laureate:${laureate.id}`] ?? "[]") as Omit<NobelCandidate, "citations">[]);
    const counts = await europePmcCounts(candidates.map((paper) => paper.pmid));
    const selection = selectNobelPapers(
      candidates.map((paper) => ({ ...paper, citations: counts.get(paper.pmid)?.citations ?? 0 })),
      mine.citations,
    );

    if (selection.papers.length < 5) {
      await ctx.finish("select", `Too few Nobel laureates' papers from ${mine.year} were found to make a fair comparison, so it is left out.`);
      await ctx.finish("evidence");
      return;
    }

    const icite = await fetchIcite([mine.pmid, ...selection.papers.map((paper) => paper.pmid)]).catch(() => null);

    // Replace Elpis's previous comparison; rows the user typed stay out of it.
    for (const row of rows.filter((entry) => entry.tableKey === "nobel_papers" && entry.values.source === "elpis")) {
      await deleteRow(ctx.db, row.id);
    }

    for (const paper of selection.papers) {
      await saveRow(ctx.db, ctx.petitionId, ctx.userId, {
        criterionKey: "major_significance",
        tableKey: "nobel_papers",
        values: {
          laureate: paper.laureate,
          pmid: paper.pmid,
          journal: counts.get(paper.pmid)?.journal || paper.journal,
          title: paper.title,
          citations: String(paper.citations),
          rcr: icite?.get(paper.pmid)?.rcr?.toFixed(2) ?? "",
          locked: "yes",
          source: "elpis",
        },
        evidenceItemIds: [],
      });
    }

    const inputs = (await getInputs(ctx.db, ctx.petitionId)).major_significance ?? {};
    await setInputs(ctx.db, ctx.petitionId, "major_significance", {
      ...inputs,
      nobel_year: String(mine.year),
      nobel_field: inputs.nobel_field_user?.trim() || mine.field,
      nobel_my_pub_row_id: mine.pubRowId,
      nobel_my_citations: String(mine.citations),
      nobel_my_rcr: icite?.get(mine.pmid)?.rcr?.toFixed(2) ?? "",
      nobel_average: selection.average.toFixed(1),
    });
    await ctx.finish(
      "select",
      `Chose ${selection.papers.length} papers by Nobel laureates from ${mine.year}: their average is ${selection.average.toFixed(1)} citations against your ${mine.citations}.`,
    );
  }

  // 5. The evidence: Europe PMC "Cited by" for every paper, in one printout; the iCite RCR record.
  if (!ctx.isFinished("evidence")) {
    if (ctx.outOfTime()) return;
    await ctx.progress("Printing the citation records of the compared papers…");
    const current = (await listRows(ctx.db, ctx.petitionId)).filter((row) => row.tableKey === "nobel_papers" && row.values.source === "elpis");
    const papers = [
      { who: "My paper", pmid: mine.pmid, journal: mine.journal, title: pubs.find((pub) => pub.rowId === mine.pubRowId)?.title ?? "", citations: mine.citations, rcr: "" },
      ...current.map((row) => ({
        who: row.values.laureate ?? "",
        pmid: row.values.pmid ?? "",
        journal: row.values.journal ?? "",
        title: row.values.title ?? "",
        citations: Number(row.values.citations ?? 0),
        rcr: row.values.rcr ?? "",
      })),
    ];
    const sections: ReportSection[] = [];

    for (const paper of papers) {
      const citing = await europePmcCiting(paper.pmid);
      sections.push({
        heading: `${paper.who}: ${paper.title} ${paper.journal} ${mine.year}. PMID ${paper.pmid}`,
        highlight: [`Cited by ${paper.citations} articles (Europe PMC)`],
        lines: citing.length > 0 ? citing : ["(Europe PMC lists the count but not the citing articles for this paper.)"],
        newPage: sections.length > 0,
      });
    }

    const retrievedAt = new Date().toISOString();
    const citationsPdf = await reportPdf({
      title: "Citations of my paper and of the papers authored by Nobel laureates",
      source: "Europe PMC (European Bioinformatics Institute), “Cited by” records",
      queries: papers.map((paper) => `${EPMC}/MED/${paper.pmid}/citations`),
      retrievedAt,
      sections,
    });
    const citationsItem = await storeGeneratedPdf(ctx.db, {
      petitionId: ctx.petitionId,
      bytes: citationsPdf,
      title: "Citations of the papers authored by Nobel laureates and my paper (Europe PMC)",
      criterionKeys: ["major_significance", "major_significance:nobel_citations_evidence"],
      researchMeta: { sourceUrl: "https://europepmc.org", resolvedDomain: "europepmc.org", officialDomainVerified: true, retrievedAt, quote: "", emphasisPhrase: null, query: null },
    });
    const inputs = (await getInputs(ctx.db, ctx.petitionId)).major_significance ?? {};
    const rcrQuery = `https://icite.od.nih.gov/api/pubs?pmids=${papers.map((paper) => paper.pmid).join(",")}`;
    const rcrPdf = await reportPdf({
      title: "Relative Citation Ratio (RCR) of my paper and of the papers authored by Nobel laureates",
      source: "NIH Office of Portfolio Analysis, iCite",
      queries: [rcrQuery],
      retrievedAt,
      sections: [
        {
          heading: "Papers",
          lines: papers.map((paper) => `${paper.who} · PMID ${paper.pmid} · ${paper.journal} · RCR ${paper.who === "My paper" ? inputs.nobel_my_rcr || "n/a" : paper.rcr || "n/a"}`),
        },
      ],
    });
    const rcrItem = await storeGeneratedPdf(ctx.db, {
      petitionId: ctx.petitionId,
      bytes: rcrPdf,
      title: "Relative Citation Ratio of the papers authored by Nobel laureates and my paper (NIH iCite)",
      criterionKeys: ["major_significance", "major_significance:nobel_rcr_evidence"],
      researchMeta: { sourceUrl: "https://icite.od.nih.gov", resolvedDomain: "icite.od.nih.gov", officialDomainVerified: true, retrievedAt, quote: "", emphasisPhrase: null, query: rcrQuery },
    });
    await setInputs(ctx.db, ctx.petitionId, "major_significance", { ...inputs, nobel_citations_evidence: citationsItem.id, nobel_rcr_evidence: rcrItem.id });
    await ctx.finish("evidence", `Filed the Europe PMC citation records of all ${papers.length} papers (the “Cited by” line highlighted) and their iCite RCR record.`);
  }

  // 6. The rationale's sources (needs Claude): a published, openly readable
  // article stating each premise, quoted word for word from the filed page.
  if (!researchEnabled()) {
    for (const premise of RATIONALE) {
      if (!ctx.isFinished(premise.id)) await ctx.finish(premise.id, "The rationale's supporting articles need Claude (add ANTHROPIC_API_KEY); the comparison is written without them.", false);
    }

    return;
  }

  for (const premise of RATIONALE) {
    if (ctx.isFinished(premise.id)) continue;
    if (ctx.outOfTime()) return;

    const inputs = (await getInputs(ctx.db, ctx.petitionId)).major_significance ?? {};

    if (inputs[premise.id]) {
      await ctx.finish(premise.id);
      continue;
    }

    await ctx.progress(`Finding a published source for: ${premise.claim}…`);
    const { data, pages } = await webResearch({
      system: `You find peer-reviewed, openly readable scholarly articles for an immigration petition. Accuracy matters more than speed. Read the article page (web_fetch) and copy one sentence from it word for word. Never invent or paraphrase a quotation. Leave fields empty if you cannot find one.`,
      prompt: `Find a peer-reviewed article (open access, on the publisher's site or PubMed Central) that states: "${premise.claim}". Return its page URL, its citation, and one sentence from it, copied exactly, that states this.`,
      schema: Rationale,
      maxSearches: 8,
      maxFetches: 8,
    });

    if (!data.url || !data.sentence.trim()) {
      await ctx.finish(premise.id, `No openly readable source was found for: ${premise.claim}.`);
      continue;
    }

    const page = await captureAsExhibit(ctx.db, ctx.petitionId, {
      url: data.url,
      title: data.citation.trim() || premise.title,
      tags: ["major_significance", `major_significance:${premise.id}`],
      mustContain: [],
      fallbackText: pages.get(data.url),
      quote: data.sentence.trim(),
      accept: (text) => (quoteOnPage(data.sentence, text) ? null : "The sentence is not on the article page."),
    });

    if (page.status !== "ok") {
      await ctx.finish(premise.id, `The source for “${premise.claim}” could not be filed (${page.reason}).`);
      continue;
    }

    const latest = (await getInputs(ctx.db, ctx.petitionId)).major_significance ?? {};
    await setInputs(ctx.db, ctx.petitionId, "major_significance", { ...latest, [premise.id]: page.item.id });
    await ctx.finish(premise.id, `Filed a source for: ${premise.claim}.`);
  }
}

const Rationale = z.object({
  url: z.string().describe("The article's page URL, or empty."),
  citation: z.string().describe("Authors, title, journal, year."),
  sentence: z.string().describe("One sentence copied word for word from the article, or empty."),
});

/** The comparison's premises (reference letter, IV.B12), each cited to a published source. */
const RATIONALE = [
  { id: "rationale_correlation_evidence", claim: "the number of citations to a scientist's publications correlates with other assessments of the scientist's impact or influence", title: "Citations correlate with scientific impact" },
  { id: "rationale_laureates_evidence", claim: "Nobel laureates tend to be more highly cited than the average scientist", title: "Nobel laureates are highly cited" },
  { id: "rationale_fields_evidence", claim: "different scientific fields have different intrinsic citation rates", title: "Fields differ in citation rates" },
  { id: "rationale_age_evidence", claim: "older publications have had more time to accrue citations than newer publications", title: "Older papers accrue more citations" },
];
