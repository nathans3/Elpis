import "server-only";
import { z } from "zod/v4";
import { listRows } from "@/lib/db/repository";
import { normalizeText } from "@/lib/pipeline/text";
import { saveRow } from "@/lib/records/save-row";
import { captureAsExhibit, quoteOnPage, webResearch } from "./agent";
import { requestPage } from "./page-requests";
import { reuseVerifiedQuotes } from "./shared-pages";
import type { JobContext } from "./jobs";

/**
 * IV.A2, conferences: for each meeting the petitioner presented at (from the
 * presentations table), find the meeting's own call for abstracts or
 * submission rules, file it as an exhibit, and quote the sentence requiring
 * original, unpublished work. Like the journal policies, this shows the work
 * had to be original to be accepted.
 */

const Rules = z.object({
  found: z.boolean().describe("True only if the conference's own official call for abstracts / submission guidelines page was found."),
  page_url: z.string(),
  name_on_page: z.string().describe("The conference's name exactly as printed on that page."),
  originality_quote: z.string().describe("One sentence copied word for word requiring original / unpublished / novel work, or empty."),
  originality_emphasis: z.array(z.string()).describe("Words inside the quote to emphasise, e.g. 'original', 'not been published'."),
  note: z.string(),
});

const SYSTEM = `You research scientific conferences for an immigration petition. Accuracy matters more than speed.
- Find the conference's OWN official page with its call for abstracts or abstract submission rules (the organising society's website), for the given year if available, otherwise the most recent edition.
- Read the page (web_fetch). Quote ONE sentence word for word that requires submissions to be original, unpublished or novel. Leave it empty if the page does not say so. Never paraphrase.`;

export async function runConferencesJob(ctx: JobContext): Promise<void> {
  const rows = await listRows(ctx.db, ctx.petitionId);
  const conferences = new Map<string, { name: string; year: string }>();

  for (const row of rows.filter((entry) => entry.tableKey === "presentations")) {
    const name = (row.values.conference ?? "").trim();

    if (!name) continue;

    const key = normalizeText(name);
    const year = (row.values.year ?? "").trim();

    if (!conferences.has(key) || year > (conferences.get(key)!.year ?? "")) conferences.set(key, { name, year });
  }

  const have = new Set(
    rows
      .filter((row) => row.tableKey === "quotes" && row.values.subject_type === "conference" && row.values.kind === "originality" && row.values.verification === "verified")
      .map((row) => row.values.subject_key),
  );

  ctx.setTotal(conferences.size);

  for (const [key, conference] of conferences) {
    if (ctx.isFinished(key)) continue;
    if (ctx.outOfTime()) return;

    if (have.has(key)) {
      await ctx.finish(key);
      continue;
    }

    if ((await reuseVerifiedQuotes(ctx.db, ctx.petitionId, ctx.userId, { type: "conference", key, name: conference.name }, ["originality"])).length > 0) {
      await ctx.finish(key, `${conference.name}: reused its submission rules from your other petition.`);
      continue;
    }

    await ctx.progress(`Reading the submission rules of ${conference.name}…`);
    const { data, pages } = await webResearch({
      system: SYSTEM,
      prompt: `Conference: "${conference.name}"${conference.year ? ` (${conference.year})` : ""}.\nFind its official call for abstracts / submission guidelines and the sentence requiring original work.`,
      schema: Rules,
    });

    if (!data.found || !data.page_url) {
      await requestPage(ctx.db, ctx.petitionId, {
        kind: "quote_page",
        criterion: "original_contributions",
        title: `Abstract submission guidelines of ${conference.name}${conference.year ? ` ${conference.year}` : ""}`,
        url: `https://www.google.com/search?q=${encodeURIComponent(`${conference.name} ${conference.year} call for abstracts submission guidelines`)}`,
        why: `Elpis could not find the rules online (${data.note}).`,
        subjectType: "conference",
        subject: conference.name,
        subjectKey: key,
        needs: ["originality"],
        quotes: [],
      });
      await ctx.finish(key, `${conference.name}: no official submission rules found online (${data.note}).`);
      continue;
    }

    const page = await captureAsExhibit(ctx.db, ctx.petitionId, {
      url: data.page_url,
      title: `${conference.name} - Abstract submission guidelines`,
      tags: ["original_contributions", "conferences:about"],
      mustContain: [(data.name_on_page.trim() || conference.name).split(/[:(]/)[0]!.trim()],
      fallbackText: pages.get(data.page_url),
    });

    if (page.status !== "ok") {
      await requestPage(ctx.db, ctx.petitionId, {
        kind: "quote_page",
        criterion: "original_contributions",
        title: `Abstract submission guidelines of ${conference.name}`,
        url: data.page_url,
        why: page.reason,
        subjectType: "conference",
        subject: conference.name,
        subjectKey: key,
        needs: ["originality"],
        quotes: data.originality_quote?.trim() ? [{ kind: "originality", quote: data.originality_quote, emphasis: data.originality_emphasis ?? [] }] : [],
      });
      await ctx.finish(key, `${conference.name}: the submission rules could not be filed (${page.reason}). Save them from “Pages for you to save”.`);
      continue;
    }

    const quote = data.originality_quote.trim();

    if (!quote || !quoteOnPage(quote, page.text)) {
      await ctx.finish(key, `${conference.name}: filed its submission rules, but they do not require original work in so many words.`);
      continue;
    }

    await saveRow(ctx.db, ctx.petitionId, ctx.userId, {
      criterionKey: "records",
      tableKey: "quotes",
      values: {
        subject_type: "conference",
        subject: conference.name,
        kind: "originality",
        quote,
        emphasis: data.originality_emphasis.filter((word) => quote.toLowerCase().includes(word.toLowerCase())).join(" | "),
        source_evidence: page.item.id,
        source: "elpis",
      },
      evidenceItemIds: [],
    });
    await ctx.finish(key, `${conference.name}: its submission rules require original work (quoted and filed).`);
  }
}
