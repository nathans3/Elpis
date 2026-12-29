import "server-only";
import { z } from "zod/v4";
import { listRows } from "@/lib/db/repository";
import { normalizeJournalName } from "@/lib/research/journals";
import { saveRow } from "@/lib/records/save-row";
import { captureAsExhibit, quoteOnPage, webResearch } from "./agent";
import { requestPage } from "./page-requests";
import { reuseVerifiedQuotes } from "./shared-pages";
import type { JobContext } from "./jobs";

/**
 * IV.B5 criteria for selection of reviewers, for the journals the petitioner
 * REVIEWED for (from the manuscript reviews table; never the journals they
 * published in). For each: the journal's or publisher's own page on how
 * reviewers are chosen (quoted word for word), and the journal's rejection
 * or acceptance rate where it publishes one. Both pages are filed as
 * exhibits; the user can add or replace evidence in the panel.
 */

const Criteria = z.object({
  publisher: z.string().describe("The journal's publisher, e.g. 'MDPI', or empty."),
  criteria_url: z.string().describe("Official page (journal or publisher) describing how reviewers are selected / reviewer requirements, or empty."),
  criteria_quote: z.string().describe("One sentence copied word for word stating what reviewers must have (expertise, significant contribution, publications…), or empty."),
  criteria_emphasis: z.array(z.string()),
  expert_url: z.string().describe("Official page of the journal describing its peer review (e.g. manuscripts are assigned to independent experts), or empty."),
  expert_quote: z.string().describe("One sentence from that page, word for word, saying manuscripts are reviewed by experts / independent experts in the field, or empty."),
  expert_emphasis: z.array(z.string()),
  rate_url: z.string().describe("Official page stating the journal's rejection or acceptance rate, or empty."),
  rate_kind: z.enum(["", "rejection", "acceptance"]),
  rate_percent: z.number().describe("The stated rate in percent, or 0."),
  rate_quote: z.string().describe("The sentence stating the rate, copied word for word, or empty."),
  note: z.string(),
});

const SYSTEM = `You research scientific journals for an immigration petition. Accuracy matters more than speed.
- Find the journal's or its publisher's OWN official pages (never third-party sites): (1) how reviewers are selected or what reviewers must have; (2) how the journal's peer review works (e.g. "assigned to at least two independent experts"); (3) the journal's rejection or acceptance rate, if it publishes one.
- Read each page (web_fetch). Copy sentences word for word. Leave anything not stated empty; never estimate a rate.`;

export async function runReviewersJob(ctx: JobContext): Promise<void> {
  const rows = await listRows(ctx.db, ctx.petitionId);
  const journals = new Map<string, string>();

  for (const row of rows.filter((entry) => entry.tableKey === "manuscript_reviews")) {
    const name = (row.values.journal ?? "").trim();

    if (name && !journals.has(normalizeJournalName(name))) journals.set(normalizeJournalName(name), name);
  }

  const verifiedQuote = (key: string, kind = "reviewer_criteria") =>
    rows.some((row) => row.tableKey === "quotes" && row.values.subject_type === "journal" && row.values.subject_key === key && row.values.kind === kind && row.values.verification === "verified");
  const profiles = rows.filter((row) => row.tableKey === "journal_profiles");

  ctx.setTotal(journals.size);

  // A publisher's page covering several journals is filed once and reused.
  const filedPages = new Map<string, { item: { id: string }; text: string }>();
  const capture = async (input: Parameters<typeof captureAsExhibit>[2]) => {
    const known = filedPages.get(input.url);

    if (known) {
      const reason = input.accept?.(known.text) ?? null;

      return reason ? ({ status: "rejected", reason } as const) : ({ status: "ok", item: known.item, text: known.text } as const);
    }

    const page = await captureAsExhibit(ctx.db, ctx.petitionId, input);

    if (page.status === "ok") filedPages.set(input.url, { item: page.item, text: page.text });

    return page;
  };

  for (const [key, journal] of journals) {
    if (ctx.isFinished(key)) continue;
    if (ctx.outOfTime()) return;

    const profile = profiles.find((row) => row.values.journal_key === key);
    const hasRate = Boolean((profile?.values.acceptance_rate ?? "").trim());
    // Criteria pages verified in your other petitions are reused, not researched again.
    const reused = await reuseVerifiedQuotes(
      ctx.db,
      ctx.petitionId,
      ctx.userId,
      { type: "journal", key, name: journal },
      ["reviewer_criteria", "expert_review"].filter((kind) => !verifiedQuote(key, kind)),
    );
    const hasCriteria = verifiedQuote(key) || reused.includes("reviewer_criteria");
    const hasExpert = verifiedQuote(key, "expert_review") || reused.includes("expert_review");

    if (hasCriteria && hasExpert && hasRate) {
      await ctx.finish(key);
      continue;
    }

    await ctx.progress(`Finding how ${journal} selects reviewers…`);
    const { data, pages } = await webResearch({
      system: SYSTEM,
      prompt: `Journal: "${journal}". Find (1) its official reviewer selection criteria, (2) the sentence describing its peer review by experts, and (3) its official rejection or acceptance rate.`,
      schema: Criteria,
    });
    const found: string[] = [];

    if (!hasCriteria && data.criteria_url && data.criteria_quote.trim()) {
      const page = await capture({
        url: data.criteria_url,
        title: `Criteria for selection of reviewers - ${data.publisher.trim() || journal}`,
        tags: ["major_significance", "reviewers:criteria"],
        mustContain: [],
        fallbackText: pages.get(data.criteria_url),
        accept: (text) => (quoteOnPage(data.criteria_quote, text) ? null : "The criteria sentence is not on the page."),
      });

      if (page.status !== "ok") {
        await requestPage(ctx.db, ctx.petitionId, {
          kind: "quote_page",
          criterion: "major_significance",
          title: `Reviewer selection criteria of ${data.publisher.trim() || journal}`,
          url: data.criteria_url,
          why: page.reason,
          subjectType: "journal",
          subject: journal,
          subjectKey: key,
          needs: ["reviewer_criteria"],
          quotes: [{ kind: "reviewer_criteria", quote: data.criteria_quote, emphasis: data.criteria_emphasis }],
        });
      }

      if (page.status === "ok") {
        const quote = data.criteria_quote.trim();
        await saveRow(ctx.db, ctx.petitionId, ctx.userId, {
          criterionKey: "records",
          tableKey: "quotes",
          values: {
            subject_type: "journal",
            subject: journal,
            kind: "reviewer_criteria",
            quote,
            emphasis: data.criteria_emphasis.filter((word) => quote.toLowerCase().includes(word.toLowerCase())).join(" | "),
            source_evidence: page.item.id,
            source: "elpis",
          },
          evidenceItemIds: [],
        });
        found.push("its reviewer selection criteria");
      }
    }

    if (!hasExpert && data.expert_url && data.expert_quote.trim()) {
      const page = await capture({
        url: data.expert_url,
        title: `Peer review at ${journal}`,
        tags: ["sustained_acclaim", "reviewers:expert"],
        mustContain: [],
        fallbackText: pages.get(data.expert_url),
        accept: (text) => (quoteOnPage(data.expert_quote, text) ? null : "The peer-review sentence is not on the page."),
      });

      if (page.status !== "ok") {
        await requestPage(ctx.db, ctx.petitionId, {
          kind: "quote_page",
          criterion: "sustained_acclaim",
          title: `Peer-review page of ${journal}`,
          url: data.expert_url,
          why: page.reason,
          subjectType: "journal",
          subject: journal,
          subjectKey: key,
          needs: ["expert_review"],
          quotes: [{ kind: "expert_review", quote: data.expert_quote, emphasis: data.expert_emphasis }],
        });
      }

      if (page.status === "ok") {
        const quote = data.expert_quote.trim();
        await saveRow(ctx.db, ctx.petitionId, ctx.userId, {
          criterionKey: "records",
          tableKey: "quotes",
          values: {
            subject_type: "journal",
            subject: journal,
            kind: "expert_review",
            quote,
            emphasis: data.expert_emphasis.filter((word) => quote.toLowerCase().includes(word.toLowerCase())).join(" | "),
            source_evidence: page.item.id,
            source: "elpis",
          },
          evidenceItemIds: [],
        });
        found.push("how its peer review uses experts");
      }
    }

    let rate = "";
    let fromRejection = "";
    let rateEvidence = "";

    if (!hasRate && data.rate_url && data.rate_percent > 0 && data.rate_percent < 100 && data.rate_quote.trim()) {
      const page = await capture({
        url: data.rate_url,
        title: `${data.rate_kind === "rejection" ? "Rejection" : "Acceptance"} rate of ${journal}`,
        tags: ["major_significance", "reviewers:rate"],
        mustContain: [String(Math.round(data.rate_percent))],
        fallbackText: pages.get(data.rate_url),
        accept: (text) => (quoteOnPage(data.rate_quote, text) ? null : "The rate sentence is not on the page."),
      });

      if (page.status !== "ok") {
        await requestPage(ctx.db, ctx.petitionId, {
          kind: "journal_rate",
          criterion: "major_significance",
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
      }

      if (page.status === "ok") {
        const percent = data.rate_kind === "rejection" ? 100 - data.rate_percent : data.rate_percent;
        rate = String(Math.round(percent * 10) / 10);
        fromRejection = data.rate_kind === "rejection" ? "yes" : "";
        rateEvidence = page.item.id;
        found.push(`its ${data.rate_kind} rate (${data.rate_percent}%)`);
      }
    }

    if (rate || data.publisher.trim()) {
      await saveRow(ctx.db, ctx.petitionId, ctx.userId, {
        rowId: profile?.id,
        criterionKey: "records",
        tableKey: "journal_profiles",
        values: {
          ...(profile?.values ?? {}),
          journal: profile?.values.journal ?? journal,
          publisher: (profile?.values.publisher ?? "").trim() || data.publisher.trim(),
          ...(rate ? { acceptance_rate: rate, acceptance_from_rejection: fromRejection, acceptance_evidence: rateEvidence } : {}),
        },
        evidenceItemIds: profile?.evidenceItemIds ?? [],
      });
    }

    await ctx.finish(key, found.length > 0 ? `${journal}: found ${found.join(" and ")}.` : `${journal}: no official reviewer criteria or rate found online (${data.note}). You can add your own.`, found.length === 0);
  }
}
