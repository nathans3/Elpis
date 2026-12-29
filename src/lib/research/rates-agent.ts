import "server-only";
import { z } from "zod/v4";
import { listRows } from "@/lib/db/repository";
import { normalizeJournalName } from "@/lib/research/journals";
import { publicationIndex } from "@/lib/pipeline/views";
import { saveRow } from "@/lib/records/save-row";
import { captureAsExhibit, quoteOnPage, webResearch } from "./agent";
import { requestPage } from "./page-requests";
import type { JobContext } from "./jobs";

/**
 * VI.C very selective journals: for every journal the petitioner PUBLISHED
 * in, the journal's own stated acceptance (or rejection) rate, from its
 * official page, filed as the exhibit with the rate sentence checked against
 * it. A rejection rate is converted to the acceptance rate (marked "*").
 * Reviewed journals get their rate from the reviewers job.
 */

const Rate = z.object({
  publisher: z.string().describe("The journal's publisher, or empty."),
  rate_url: z.string().describe("Official page (journal or publisher) stating the journal's acceptance or rejection rate, or empty."),
  rate_kind: z.enum(["", "rejection", "acceptance"]),
  rate_percent: z.number().describe("The stated rate in percent, or 0."),
  rate_quote: z.string().describe("The sentence or table text stating the rate, copied word for word, or empty."),
  note: z.string(),
});

const SYSTEM = `You research scientific journals for an immigration petition. Accuracy matters more than speed.
- Find the journal's OWN official page (journal site or publisher's journal statistics) stating its acceptance or rejection rate. Never use third-party sites.
- Read the page (web_fetch) and copy the text stating the rate word for word. Never estimate a rate; leave fields empty if none is published.`;

/** The acceptance rate stored for a stated rate (pure, tested). */
export function acceptanceFrom(kind: "rejection" | "acceptance", percent: number): number {
  return Math.round((kind === "rejection" ? 100 - percent : percent) * 10) / 10;
}

export async function runRatesJob(ctx: JobContext): Promise<void> {
  const rows = await listRows(ctx.db, ctx.petitionId);
  const journals = new Map<string, string>();

  for (const pub of publicationIndex(rows.filter((row) => row.tableKey === "publications")).values()) {
    const key = normalizeJournalName(pub.journal);

    if (key && !journals.has(key)) journals.set(key, pub.journal);
  }

  const profiles = rows.filter((row) => row.tableKey === "journal_profiles");

  ctx.setTotal(journals.size);

  for (const [key, journal] of journals) {
    if (ctx.isFinished(key)) continue;
    if (ctx.outOfTime()) return;

    const profile = profiles.find((row) => row.values.journal_key === key);

    if ((profile?.values.acceptance_rate ?? "").trim() && profile?.values.acceptance_evidence) {
      await ctx.finish(key);
      continue;
    }

    await ctx.progress(`Finding the acceptance rate of ${journal}…`);
    const { data, pages } = await webResearch({ system: SYSTEM, prompt: `Journal: "${journal}". Find its official acceptance or rejection rate.`, schema: Rate, maxSearches: 6, maxFetches: 6 });

    if (!data.rate_url || !data.rate_kind || data.rate_percent <= 0 || data.rate_percent >= 100 || !data.rate_quote.trim()) {
      await ctx.finish(key, `${journal}: no official acceptance or rejection rate is published${data.note ? ` (${data.note})` : ""}.`);
      continue;
    }

    const page = await captureAsExhibit(ctx.db, ctx.petitionId, {
      url: data.rate_url,
      title: `${data.rate_kind === "rejection" ? "Rejection" : "Acceptance"} rate of ${journal}`,
      tags: ["top_of_field", "top_of_field:acceptance_rate"],
      mustContain: [String(Math.round(data.rate_percent))],
      fallbackText: pages.get(data.rate_url),
      quote: data.rate_quote,
      accept: (text) => (quoteOnPage(data.rate_quote, text) ? null : "The rate is not on the page."),
    });

    if (page.status !== "ok") {
      await requestPage(ctx.db, ctx.petitionId, {
        kind: "journal_rate",
        criterion: "top_of_field",
        title: `${data.rate_kind === "rejection" ? "Rejection" : "Acceptance"} rate page of ${journal}`,
        url: data.rate_url,
        why: page.reason,
        subjectType: "journal",
        subject: journal,
        subjectKey: key,
        needs: ["rate"],
        quotes: [{ kind: "rate", quote: data.rate_quote, emphasis: [] }],
        extra: { rate_kind: data.rate_kind, rate_percent: String(data.rate_percent) },
      });
      await ctx.finish(key, `${journal}: the rate page could not be filed (${page.reason}). Save it from “Pages for you to save”.`);
      continue;
    }

    const acceptance = acceptanceFrom(data.rate_kind, data.rate_percent);
    await saveRow(ctx.db, ctx.petitionId, ctx.userId, {
      rowId: profile?.id,
      criterionKey: "records",
      tableKey: "journal_profiles",
      values: {
        ...(profile?.values ?? {}),
        journal: profile?.values.journal ?? journal,
        publisher: (profile?.values.publisher ?? "").trim() || data.publisher.trim(),
        acceptance_rate: String(acceptance),
        acceptance_from_rejection: data.rate_kind === "rejection" ? "yes" : "",
        acceptance_evidence: page.item.id,
      },
      evidenceItemIds: profile?.evidenceItemIds ?? [],
    });
    await ctx.finish(key, `${journal}: ${data.rate_kind} rate ${data.rate_percent}% (acceptance ${acceptance}%); page filed.`);
  }
}
