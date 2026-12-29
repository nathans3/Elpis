import "server-only";
import { z } from "zod/v4";
import { listRows } from "@/lib/db/repository";
import { normalizeJournalName } from "@/lib/research/journals";
import { publicationIndex } from "@/lib/pipeline/views";
import { saveRow } from "@/lib/records/save-row";
import { captureAsExhibit, webResearch } from "./agent";
import { scholarPosition } from "./scholar-rank";
import { requestPage } from "./page-requests";
import type { JobContext } from "./jobs";

/**
 * VI.D / VI.F Google Scholar Metrics ranks. For each journal the petitioner
 * reviewed for (first, as asked) and published in: Claude finds the Google
 * Scholar Metrics subcategories whose top-20 list includes the journal; Elpis
 * prints the best one, confirms the journal's position on the printed page
 * itself and files it as the exhibit. Scimago ranks come from the pipeline.
 */

const Categories = z.object({
  categories: z
    .array(
      z.object({
        name: z.string().describe("Subcategory name as shown, e.g. 'Cell Biology'."),
        url: z.string().describe("Its page: https://scholar.google.com/citations?view_op=top_venues&hl=en&vq=..."),
        position: z.number().describe("The journal's position in that list (1-20)."),
      }),
    )
    .describe("Google Scholar Metrics subcategories whose top-20 list includes the journal, best position first. Empty if none."),
  note: z.string(),
});

const SYSTEM = `You look up Google Scholar Metrics (scholar.google.com/citations?view_op=top_venues) for an immigration petition. Accuracy matters more than speed.
- Find the subcategory pages (vq=...) whose top-20 publication list includes the journal, and its position in each. Read each page (web_fetch) to confirm.
- Never guess a position. Return an empty list if the journal is in no top-20 list.`;

export async function runScholarJob(ctx: JobContext): Promise<void> {
  const rows = await listRows(ctx.db, ctx.petitionId);
  const journals = new Map<string, string>();

  // Reviewed journals first, then published ones.
  for (const row of rows.filter((entry) => entry.tableKey === "manuscript_reviews")) {
    const key = normalizeJournalName(row.values.journal ?? "");

    if (key && !journals.has(key)) journals.set(key, row.values.journal!.trim());
  }

  for (const pub of publicationIndex(rows.filter((row) => row.tableKey === "publications")).values()) {
    const key = normalizeJournalName(pub.journal);

    if (key && !journals.has(key)) journals.set(key, pub.journal);
  }

  const rankings = rows.filter((row) => row.tableKey === "journal_rankings");

  ctx.setTotal(journals.size);

  for (const [key, journal] of journals) {
    if (ctx.isFinished(key)) continue;
    if (ctx.outOfTime()) return;

    const ranking = rankings.find((row) => row.values.journal_key === key);

    if (ranking?.values.gs_rank && ranking.values.gs_evidence) {
      await ctx.finish(key);
      continue;
    }

    await ctx.progress(`Finding ${journal} in Google Scholar Metrics…`);
    const { data, pages } = await webResearch({ system: SYSTEM, prompt: `Journal: "${journal}". Which Google Scholar Metrics subcategories list it in their top 20, and at what position?`, schema: Categories, maxSearches: 6, maxFetches: 8 });
    const candidates = [...data.categories].filter((entry) => /scholar\.google\.[a-z.]+\/citations\?.*view_op=top_venues/.test(entry.url)).sort((a, b) => a.position - b.position);
    let filed = false;
    let blocked = false;

    for (const candidate of candidates.slice(0, 3)) {
      const page = await captureAsExhibit(ctx.db, ctx.petitionId, {
        url: candidate.url,
        title: `Google Scholar Metrics - ${candidate.name} (top publications)`,
        tags: ["top_of_field", "top_of_field:scholar_rank"],
        mustContain: [journal],
        fallbackText: pages.get(candidate.url),
        accept: (text) => (scholarPosition(text, journal) ? null : `${journal} is not in the printed list.`),
      });

      if (page.status !== "ok") {
        blocked ||= /blocks automated/i.test(page.reason);

        if (ranking) {
          await requestPage(ctx.db, ctx.petitionId, {
            kind: "scholar_rank",
            criterion: "top_of_field",
            title: `Google Scholar Metrics: ${candidate.name} (top 20, ${journal} at #${candidate.position})`,
            url: candidate.url,
            why: page.reason,
            subjectType: "journal",
            subject: journal,
            subjectKey: key,
            needs: [],
            quotes: [],
            extra: { ranking_row_id: ranking.id, category: candidate.name },
          });
        }

        // One saved page per journal is enough (its best category).
        break;
      }

      const position = scholarPosition(page.text, journal)!;

      if (!ranking) break;

      await saveRow(ctx.db, ctx.petitionId, ctx.userId, {
        rowId: ranking.id,
        criterionKey: ranking.criterionKey,
        tableKey: "journal_rankings",
        values: { ...ranking.values, gs_category: candidate.name, gs_rank: String(position), gs_evidence: page.item.id },
        evidenceItemIds: ranking.evidenceItemIds,
      });
      filed = true;
      await ctx.finish(key, `${journal}: #${position} in Google Scholar Metrics, ${candidate.name}; page filed.`);
      break;
    }

    if (!filed) {
      await ctx.finish(
        key,
        blocked
          ? `${journal}: Google Scholar blocked the page from being printed, so only its Scimago rank is used.`
          : candidates.length === 0
            ? `${journal}: not in any Google Scholar Metrics top-20 list.`
            : !ranking
              ? `${journal}: listed in Google Scholar Metrics, but it has no ranking row yet (run the publication tables first).`
              : `${journal}: its Google Scholar Metrics position could not be confirmed on the page.`,
      );
    }
  }
}
