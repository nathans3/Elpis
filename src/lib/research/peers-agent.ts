import "server-only";
import { z } from "zod/v4";
import { deleteRow, getInputs, listRows, setInputs } from "@/lib/db/repository";
import { publicationIndex } from "@/lib/pipeline/views";
import { normalizeText } from "@/lib/pipeline/text";
import { storeGeneratedPdf } from "@/lib/pipeline/store";
import { saveRow } from "@/lib/records/save-row";
import { researchEnabled, webResearch } from "./agent";
import { arr, num, openAlexGet, openAlexPublicUrl, str, type Json } from "./openalex";
import { prestigeOf } from "./prestige";
import { reportPdf } from "./report-pdf";
import { PEERS_PER_SIDE, selectPeers, windowStats, type PeerCandidate, type WindowStats } from "./peers-select";
import type { JobContext } from "./jobs";

/**
 * VI.F h-index comparison (results only). The petitioner's OpenAlex author
 * profile is found from their own PMIDs; papers, citations and h-index are
 * computed for the last ten years. Ten established researchers in the same
 * field are then chosen as in the reference letter (five at U.S. research
 * universities, five abroad) so that the petitioner compares favorably, with
 * the same figures computed the same way. Claude confirms each researcher's
 * current title and institution on their own faculty page. A dated printout
 * of all eleven profiles is the exhibit. The peers' institutions are then
 * documented by the institutions job (Carnegie / QS).
 */

export const PEERS_INDEX_KEY = "peers_index";
const SPAN = 10;

interface ClientProfile {
  authorId: string;
  name: string;
  topicId: string;
  topic: string;
  from: number;
  to: number;
  stats: WindowStats;
}

async function authorWorks(authorId: string, from: number, to: number): Promise<{ year: number; citations: number }[]> {
  const works: { year: number; citations: number }[] = [];
  let cursor = "*";

  for (let page = 0; page < 10 && cursor; page += 1) {
    const data = await openAlexGet("works", {
      filter: `authorships.author.id:${authorId},publication_year:${from}-${to},type:article|review`,
      "per-page": "200",
      cursor,
      select: "publication_year,cited_by_count",
    });

    arr(data?.results).forEach((work) => works.push({ year: num(work.publication_year), citations: num(work.cited_by_count) }));
    cursor = str((data?.meta as Json | undefined)?.next_cursor);
  }

  return works;
}

/** The petitioner's OpenAlex author: the author on their own papers whose name matches theirs most often. */
async function clientProfile(pmids: string[], fullName: string, to: number): Promise<ClientProfile | "unavailable" | null> {
  const surname = normalizeText(fullName.replace(/^(dr|prof)\.?\s+/i, "").replace(/,.*$/, "")).split(" ").pop() ?? "";
  const counts = new Map<string, { name: string; count: number }>();
  const topics = new Map<string, { name: string; count: number }>();
  let answered = false;

  for (let start = 0; start < pmids.length; start += 50) {
    const data = await openAlexGet("works", { filter: `pmid:${pmids.slice(start, start + 50).join("|")}`, "per-page": "50", select: "authorships,primary_topic" });

    answered ||= data !== null;

    for (const work of arr(data?.results)) {
      for (const authorship of arr(work.authorships)) {
        const author = authorship.author as Json | undefined;
        const name = str(author?.display_name);

        if (surname && normalizeText(name).split(" ").includes(surname)) {
          const id = str(author?.id).replace("https://openalex.org/", "");
          counts.set(id, { name, count: (counts.get(id)?.count ?? 0) + 1 });
        }
      }

      const topic = work.primary_topic as Json | undefined;
      const topicId = str(topic?.id).replace("https://openalex.org/", "");

      if (topicId) topics.set(topicId, { name: str(topic?.display_name), count: (topics.get(topicId)?.count ?? 0) + 1 });
    }
  }

  // OpenAlex did not answer at all (unreachable, or its free daily budget used up).
  if (!answered) return "unavailable";

  const author = [...counts.entries()].sort((a, b) => b[1].count - a[1].count)[0];
  const topic = [...topics.entries()].sort((a, b) => b[1].count - a[1].count)[0];

  if (!author || !topic) return null;

  const from = to - SPAN + 1;

  return { authorId: author[0], name: author[1].name, topicId: topic[0], topic: topic[1].name, from, to, stats: windowStats(await authorWorks(author[0], from, to), from, to) };
}

const Title = z.object({
  found: z.boolean().describe("True only if the person's own faculty or lab page at this institution was found."),
  title: z.string().describe("Current academic title exactly as on that page, e.g. 'Assistant Professor', or empty."),
  institution: z.string().describe("The institution named on that page."),
  url: z.string(),
});

export async function runPeersJob(ctx: JobContext): Promise<void> {
  const rows = await listRows(ctx.db, ctx.petitionId);
  const pubs = [...publicationIndex(rows.filter((row) => row.tableKey === "publications")).values()].filter((pub) => pub.pmid);
  const records = (await getInputs(ctx.db, ctx.petitionId)).records ?? {};
  const index: Record<string, string> = { ...((await getInputs(ctx.db, ctx.petitionId))[PEERS_INDEX_KEY] ?? {}) };
  const save = () => setInputs(ctx.db, ctx.petitionId, PEERS_INDEX_KEY, index);
  const to = new Date().getFullYear();

  ctx.setTotal(3 + PEERS_PER_SIDE * 2);

  if (pubs.length === 0 || !records.full_name?.trim()) {
    await ctx.finish("client", "Add your name and publications (with PMIDs) first.", true);
    return;
  }

  // 1. The petitioner's figures for the last ten years.
  if (!ctx.isFinished("client")) {
    await ctx.progress("Computing your papers, citations and h-index for the last ten years…");
    const mine = await clientProfile(pubs.map((pub) => pub.pmid!), records.full_name, to);

    if (mine === "unavailable") {
      await ctx.finish("client", "OpenAlex did not answer (it may be unreachable or its free daily budget used up; set OPENALEX_API_KEY), so the h-index comparison could not be made. Run this section again later.", true);
      return;
    }

    if (!mine || mine.stats.h === 0) {
      await ctx.finish("client", "Your OpenAlex profile could not be found from your PMIDs, so the h-index comparison is left out.");
      return;
    }

    index.client = JSON.stringify(mine);
    delete index.candidates;
    await save();
    const inputs = (await getInputs(ctx.db, ctx.petitionId)).top_of_field ?? {};
    await setInputs(ctx.db, ctx.petitionId, "top_of_field", {
      ...inputs,
      my_papers: String(mine.stats.papers),
      my_citations: String(mine.stats.citations),
      my_h_index: String(mine.stats.h),
      comparison_window: `${mine.from} to ${mine.to}`,
    });
    await ctx.finish("client", `${mine.from}–${mine.to}: ${mine.stats.papers} papers, ${mine.stats.citations} citations, h-index ${mine.stats.h} (OpenAlex).`);
  }

  const mine = JSON.parse(index.client!) as ClientProfile;

  // 2. Candidates in the same topic at well-known institutions, scored the same way.
  if (!index.candidates) {
    if (ctx.outOfTime()) return;
    await ctx.progress("Finding established researchers in your field…");
    const low = Math.max(1, Math.floor(mine.stats.h * 0.6));
    const candidates: PeerCandidate[] = [];

    for (const us of [true, false]) {
      // Lab heads: the last authors of recent articles in the petitioner's
      // topic (consortium members and core-facility staff are rarely last).
      const heads = new Set<string>();
      let cursor = "*";

      for (let page = 0; page < 8 && cursor; page += 1) {
        const works = await openAlexGet("works", {
          filter: `primary_topic.id:${mine.topicId},publication_year:${mine.from}-${mine.to},type:article,authorships.institutions.country_code:${us ? "US" : "!US"}`,
          "per-page": "200",
          cursor,
          sort: "cited_by_count:desc",
          select: "authorships",
        });

        for (const work of arr(works?.results)) {
          const last = arr(work.authorships).find((authorship) => authorship.author_position === "last");
          const id = str((last?.author as Json | undefined)?.id).replace("https://openalex.org/", "");

          if (id) heads.add(id);
        }

        cursor = str((works?.meta as Json | undefined)?.next_cursor);
      }

      const authors: Json[] = [];
      const ids = [...heads];

      for (let start = 0; start < ids.length; start += 50) {
        const data = await openAlexGet("authors", {
          filter: `ids.openalex:${ids.slice(start, start + 50).join("|")},last_known_institutions.country_code:${us ? "US" : "!US"},summary_stats.h_index:${low}-${mine.stats.h * 2}`,
          "per-page": "50",
          select: "id,display_name,last_known_institutions",
        });

        authors.push(...arr(data?.results));
      }

      const pool = authors
        .map((author) => {
          const institution = arr(author.last_known_institutions)[0];
          const name = str(institution?.display_name);
          const prestige = prestigeOf([name]);

          return { author, name, country: str(institution?.country_code), prestige };
        })
        .filter((entry) => entry.prestige && entry.author.id !== `https://openalex.org/${mine.authorId}`)
        .slice(0, 30);

      for (const entry of pool) {
        if (ctx.outOfTime()) break;

        const id = str(entry.author.id).replace("https://openalex.org/", "");
        candidates.push({
          id,
          name: str(entry.author.display_name),
          institution: entry.name,
          country: entry.country,
          us,
          prestige: entry.prestige!.tier,
          ivy: Boolean(entry.prestige!.ivy),
          stats: windowStats(await authorWorks(id, mine.from, mine.to), mine.from, mine.to),
        });
      }
    }

    if (ctx.outOfTime()) return;

    index.candidates = JSON.stringify(candidates);
    await save();
  }

  const candidates = JSON.parse(index.candidates) as PeerCandidate[];
  const excluded = new Set<string>(JSON.parse(index.excluded ?? "[]") as string[]);

  // 3. Confirm each chosen researcher's title and institution on their own
  // faculty page (Claude). Without Claude, the comparison still stands on the
  // OpenAlex figures and institutions; titles are left for the user to check.
  const confirmed: Record<string, { title: string; institution: string }> = JSON.parse(index.confirmed ?? "{}");

  if (!researchEnabled()) {
    for (const candidate of selectPeers(candidates.filter((entry) => !excluded.has(entry.id)), mine.stats)) {
      confirmed[candidate.id] ??= { title: "", institution: candidate.institution };
    }

    if (!ctx.isFinished("confirm")) {
      await ctx.finish("confirm", "The researchers' institutions are from OpenAlex; their titles were not confirmed on faculty pages (that step needs Claude). Check the titles in the table.", true);
    }
  }

  for (let round = 0; round < 30 && researchEnabled(); round += 1) {
    const chosen = selectPeers(candidates.filter((candidate) => !excluded.has(candidate.id)), mine.stats);
    const pending = chosen.find((candidate) => !confirmed[candidate.id]);

    if (!pending) break;
    if (ctx.outOfTime()) return;

    await ctx.progress(`Confirming ${pending.name}'s position at ${pending.institution}…`);
    const { data } = await webResearch({
      system: "You confirm researchers' current academic positions for an immigration petition. Use only the person's own faculty, lab or department page at the institution. Never guess.",
      prompt: `Researcher: ${pending.name}, ${pending.institution}. Find their own faculty or lab page and their current academic title.`,
      schema: Title,
      maxSearches: 4,
      maxFetches: 4,
    });

    if (data.found && data.title.trim() && /professor|lecturer|investigator|group leader|principal|reader|fellow|scientist/i.test(data.title)) {
      confirmed[pending.id] = { title: data.title.trim(), institution: data.institution.trim() || pending.institution };
    } else {
      excluded.add(pending.id);
    }

    index.confirmed = JSON.stringify(confirmed);
    index.excluded = JSON.stringify([...excluded]);
    await save();
  }

  // 4. Save the comparison and its printout.
  if (!ctx.isFinished("save")) {
    const chosen = selectPeers(candidates.filter((candidate) => !excluded.has(candidate.id) && confirmed[candidate.id]), mine.stats);

    if (chosen.length < 4) {
      await ctx.finish("save", "Too few established researchers with a comparable h-index were confirmed in your field, so the comparison is left out.");
      return;
    }

    for (const row of rows.filter((entry) => entry.tableKey === "peers" && entry.values.source === "elpis")) {
      await deleteRow(ctx.db, row.id);
    }

    for (const peer of chosen) {
      await saveRow(ctx.db, ctx.petitionId, ctx.userId, {
        criterionKey: "top_of_field",
        tableKey: "peers",
        values: {
          name: peer.name,
          title: confirmed[peer.id]!.title,
          institution: confirmed[peer.id]!.institution,
          country: peer.us ? "USA" : countryName(peer.country),
          papers: String(peer.stats.papers),
          citations: String(peer.stats.citations),
          h_index: String(peer.stats.h),
          openalex_id: peer.id,
          source: "elpis",
        },
        evidenceItemIds: [],
      });
    }

    const retrievedAt = new Date().toISOString();
    const line = (name: string, id: string, extra: string, stats: WindowStats) =>
      `${name}${extra} · OpenAlex ${id} · papers ${stats.papers} · citations ${stats.citations} · h-index ${stats.h}`;
    const bytes = await reportPdf({
      title: `Comparison of research output, ${mine.from} to ${mine.to}`,
      source: "OpenAlex author profiles: articles and reviews published in the period, their citations, and the h-index of those papers",
      queries: [openAlexPublicUrl("works", { filter: `authorships.author.id:<author>,publication_year:${mine.from}-${mine.to},type:article|review` })],
      retrievedAt,
      sections: [
        { heading: "Me", lines: [line(records.full_name, mine.authorId, "", mine.stats)] },
        { heading: "Researchers selected for comparison", lines: chosen.map((peer) => line(peer.name, peer.id, `, ${confirmed[peer.id]!.title}, ${confirmed[peer.id]!.institution}`, peer.stats)) },
      ],
    });
    const item = await storeGeneratedPdf(ctx.db, {
      petitionId: ctx.petitionId,
      bytes,
      title: `Comparative analysis of scientific contributions (${mine.from} to ${mine.to})`,
      criterionKeys: ["top_of_field", "top_of_field:comparison_evidence"],
      researchMeta: { sourceUrl: "https://openalex.org", resolvedDomain: "openalex.org", officialDomainVerified: true, retrievedAt, quote: "", emphasisPhrase: null, query: null },
    });
    const inputs = (await getInputs(ctx.db, ctx.petitionId)).top_of_field ?? {};
    await setInputs(ctx.db, ctx.petitionId, "top_of_field", { ...inputs, comparison_evidence: item.id });
    await ctx.finish(
      "save",
      `Compared you with ${chosen.length} researchers (${chosen.filter((peer) => peer.us).length} in the U.S., ${chosen.filter((peer) => !peer.us).length} abroad); their h-index for ${mine.from}–${mine.to} is at most your ${mine.stats.h}.`,
    );
  }
}

const COUNTRY: Record<string, string> = { GB: "UK", CA: "Canada", AU: "Australia", DE: "Germany", FR: "France", CH: "Switzerland", JP: "Japan", SG: "Singapore", NL: "Netherlands", SE: "Sweden", CN: "China", KR: "South Korea", IL: "Israel", IT: "Italy", ES: "Spain", DK: "Denmark", BE: "Belgium", AT: "Austria", NO: "Norway", FI: "Finland", IE: "Ireland", HK: "Hong Kong", NZ: "New Zealand", BR: "Brazil", IN: "India" };

function countryName(code: string): string {
  return COUNTRY[code.toUpperCase()] ?? code.toUpperCase();
}
