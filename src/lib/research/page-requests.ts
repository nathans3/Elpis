import "server-only";
import { createHash } from "node:crypto";
import { z } from "zod/v4";
import type { SupabaseClient } from "@supabase/supabase-js";
import { getInputs, linkEvidenceCriteria, listEvidence, listRows, setInputs } from "@/lib/db/repository";
import { evidenceBytes, extractPdfText } from "@/lib/quotes/verify";
import { saveRow } from "@/lib/records/save-row";
import { claudeReadingEnabled } from "@/lib/ai/claude";
import { quoteOnPage, readPdfWithClaude } from "./agent";
import { scholarPosition } from "./scholar-rank";
import { carnegieLevel, qsRank } from "./institution-standing";
import { referenceProbes } from "./reference-probes";
import { STANDARD_REFERENCES, standardReferenceTag } from "@/lib/references/standard";
import { PAGES_KEY, type PageRequest, type PageRequestInput } from "./page-request-types";

/**
 * "Pages for you to save": official pages a research job found but could not
 * file itself (the site blocks automated access, shows a sign-in wall, or the
 * page could not be found automatically). The user opens the page, saves it
 * as a PDF and drops it in; Elpis then checks the expected sentences in that
 * PDF (or, with Claude, reads it for them) and files what it proves, exactly
 * as if the job had printed the page itself.
 */

export function pageRequestId(input: Pick<PageRequestInput, "kind" | "subjectKey" | "url">): string {
  return createHash("sha1").update(`${input.kind}|${input.subjectKey}|${input.url}`).digest("hex").slice(0, 16);
}

async function readAll(db: SupabaseClient, petitionId: string): Promise<Record<string, PageRequest>> {
  const raw = (await getInputs(db, petitionId))[PAGES_KEY] ?? {};
  const out: Record<string, PageRequest> = {};

  for (const [id, value] of Object.entries(raw)) {
    try {
      out[id] = JSON.parse(value) as PageRequest;
    } catch {
      // Skip a damaged entry.
    }
  }

  return out;
}

async function writeOne(db: SupabaseClient, petitionId: string, request: PageRequest): Promise<void> {
  const raw = (await getInputs(db, petitionId))[PAGES_KEY] ?? {};
  await setInputs(db, petitionId, PAGES_KEY, { ...raw, [request.id]: JSON.stringify(request) });
}

/** Ask the user to save a page (kept once per page; a done request is not reopened). */
export async function requestPage(db: SupabaseClient, petitionId: string, input: PageRequestInput): Promise<void> {
  const id = pageRequestId(input);
  const existing = (await readAll(db, petitionId))[id];

  if (existing?.status === "done") return;

  await writeOne(db, petitionId, {
    ...input,
    id,
    status: "open",
    note: existing?.note,
    createdAt: existing?.createdAt ?? new Date().toISOString(),
  });
}

export async function listPageRequests(db: SupabaseClient, petitionId: string): Promise<PageRequest[]> {
  const all = await readAll(db, petitionId);

  // Scimago rows completed in the ranking panel close their requests.
  const scimago = Object.values(all).filter((request) => (request.kind === "scimago_export" || request.kind === "scimago_page") && request.status !== "done" && request.status !== "dismissed");

  if (scimago.length > 0) {
    const rows = await listRows(db, petitionId);

    for (const request of scimago) {
      const ranking = rows.find((row) => row.id === request.extra?.ranking_row_id);

      if (ranking?.values.status === "ok") {
        const closed: PageRequest = { ...request, status: "done", note: `Filed: #${ranking.values.rank} of ${ranking.values.total} in ${ranking.values.category}.` };
        all[request.id] = closed;
        await writeOne(db, petitionId, closed);
      }
    }
  }

  return Object.values(all).sort((a, b) => a.criterion.localeCompare(b.criterion) || a.createdAt.localeCompare(b.createdAt));
}

export async function dismissPageRequest(db: SupabaseClient, petitionId: string, id: string): Promise<void> {
  const request = (await readAll(db, petitionId))[id];

  if (request) await writeOne(db, petitionId, { ...request, status: "dismissed" });
}

const Found = z.object({
  quotes: z
    .array(z.object({ kind: z.string(), quote: z.string().describe("One sentence copied word for word from the PDF."), emphasis: z.array(z.string()) }))
    .describe("For each requested kind, the sentence that states it, or nothing for that kind."),
});

/** The sentences a request needs, found in the saved PDF: expected ones first, then Claude. */
async function sentencesIn(request: PageRequest, bytes: Uint8Array, text: string): Promise<{ kind: string; quote: string; emphasis: string[] }[]> {
  const verified = request.quotes.filter((quote) => quote.quote.trim() && quoteOnPage(quote.quote, text));
  const missing = request.needs.filter((kind) => !verified.some((quote) => quote.kind === kind));

  if (missing.length === 0 || !claudeReadingEnabled()) return verified;

  const read = await readPdfWithClaude(
    bytes,
    "You read a web page the user saved as PDF for an immigration petition. Copy sentences word for word; never paraphrase. Leave a kind out if the page does not state it.",
    `Page: ${request.title}. Find one sentence for each of: ${missing.map((kind) => `${kind} (${KIND_HINT[kind] ?? kind})`).join("; ")}.`,
    Found,
  ).catch(() => ({ quotes: [] }));

  return [...verified, ...read.quotes.filter((quote) => missing.includes(quote.kind) && quote.quote.trim() && quoteOnPage(quote.quote, text))];
}

const KIND_HINT: Record<string, string> = {
  about: "what the journal is",
  originality: "it publishes only original / novel / unpublished work",
  significance: "it publishes only significant / important work",
  reviewer_criteria: "how reviewers are selected or what they must have",
  expert_review: "manuscripts are reviewed by experts",
  rate: "the journal's acceptance or rejection rate",
  acclaim: "a sentence praising or describing the significance of the research",
  novelty: "a sentence calling the research new or novel",
  readership: "the outlet's readership or reach",
  carnegie: "the institution's Carnegie research-activity classification",
  qs: "the institution's QS World University Rankings position",
};

export type ResolveResult = { status: "done" | "not_found"; note: string; filed: string[] };

/** File what a saved PDF proves for this request. */
export async function resolvePageRequest(db: SupabaseClient, petitionId: string, userId: string, id: string, evidenceItemId: string): Promise<ResolveResult> {
  const request = (await readAll(db, petitionId))[id];

  if (!request) return { status: "not_found", note: "This request no longer exists.", filed: [] };

  const bytes = await evidenceBytes(db, petitionId, evidenceItemId);
  const text = bytes ? await extractPdfText(bytes).catch(() => "") : "";

  if (!bytes || !text.trim()) {
    return save(db, petitionId, request, evidenceItemId, { status: "not_found", note: "Elpis could not read text in this PDF. Save the page with the browser's Print → Save as PDF.", filed: [] });
  }

  const filed: string[] = [];
  const rows = await listRows(db, petitionId);

  if (request.kind === "quote_page") {
    for (const quote of await sentencesIn(request, bytes, text)) {
      await saveRow(db, petitionId, userId, {
        criterionKey: "records",
        tableKey: "quotes",
        values: {
          subject_type: request.subjectType,
          subject: request.subject,
          kind: quote.kind,
          quote: quote.quote.trim(),
          emphasis: quote.emphasis.filter((word) => quote.quote.toLowerCase().includes(word.toLowerCase())).join(" | "),
          source_evidence: evidenceItemId,
          source: "user_saved_page",
        },
        evidenceItemIds: [],
      });
      filed.push(quote.kind);
    }
  } else if (request.kind === "journal_rate") {
    const [quote] = await sentencesIn(request, bytes, text);
    const profile = rows.find((row) => row.tableKey === "journal_profiles" && row.values.journal_key === request.subjectKey);
    const percent = Number(request.extra?.rate_percent ?? 0);

    if (quote && percent > 0 && percent < 100) {
      const rejection = request.extra?.rate_kind === "rejection";
      await saveRow(db, petitionId, userId, {
        rowId: profile?.id,
        criterionKey: "records",
        tableKey: "journal_profiles",
        values: {
          ...(profile?.values ?? {}),
          journal: profile?.values.journal ?? request.subject,
          acceptance_rate: String(Math.round((rejection ? 100 - percent : percent) * 10) / 10),
          acceptance_from_rejection: rejection ? "yes" : "",
          acceptance_evidence: evidenceItemId,
        },
        evidenceItemIds: profile?.evidenceItemIds ?? [],
      });
      filed.push("rate");
    }
  } else if (request.kind === "scholar_rank") {
    const ranking = rows.find((row) => row.id === request.extra?.ranking_row_id);
    const position = scholarPosition(text, request.subject);

    if (ranking && position) {
      await saveRow(db, petitionId, userId, {
        rowId: ranking.id,
        criterionKey: ranking.criterionKey,
        tableKey: "journal_rankings",
        values: { ...ranking.values, gs_category: request.extra?.category ?? "", gs_rank: String(position), gs_evidence: evidenceItemId },
        evidenceItemIds: ranking.evidenceItemIds,
      });
      filed.push(`#${position} in ${request.extra?.category ?? "Google Scholar Metrics"}`);
    }
  } else if (request.kind === "news_article") {
    const [acclaim] = (await sentencesIn({ ...request, needs: ["acclaim"] }, bytes, text)).filter((quote) => quote.kind === "acclaim");
    const novelty = request.quotes.find((quote) => quote.kind === "novelty" && quoteOnPage(quote.quote, text));
    const mentions = (request.extra?.paper_terms ?? "").split("|").filter(Boolean);

    if (mentions.length > 0 && !mentions.some((term) => text.toLowerCase().includes(term.toLowerCase()))) {
      return save(db, petitionId, request, evidenceItemId, { status: "not_found", note: "This PDF does not name the paper, its journal or its authors, so it is not filed as coverage.", filed: [] });
    }

    await saveRow(db, petitionId, userId, {
      criterionKey: "records",
      tableKey: "media_coverage",
      values: {
        pub_row_id: request.extra?.pub_row_id ?? "",
        outlet: request.subject,
        headline: request.extra?.headline ?? "",
        acclaim_quote: acclaim?.quote ?? "",
        acclaim_emphasis: (acclaim?.emphasis ?? []).join(" | "),
        novelty_quote: novelty?.quote ?? "",
        novelty_emphasis: (novelty?.emphasis ?? []).join(" | "),
        excerpt: acclaim?.quote ?? "",
        excerpt_emphasis: (acclaim?.emphasis ?? []).join(" | "),
        source: "user_saved_page",
        article_url: request.url,
      },
      evidenceItemIds: [evidenceItemId],
    });
    await refreshMediaSummary(db, petitionId, userId, request.extra?.pub_row_id ?? "");
    filed.push("news article");
  } else if (request.kind === "institution_page") {
    const profile = rows.find((row) => row.tableKey === "institutions" && row.values.institution_key === request.subjectKey);
    const expected = request.quotes[0]?.quote ?? "";
    const quoted = expected && quoteOnPage(expected, text) ? expected : "";

    if (request.extra?.standing === "carnegie") {
      const level = carnegieLevel(quoted || text);

      if (level) {
        await saveInstitution(db, petitionId, userId, profile, request.subject, { carnegie: level, carnegie_evidence: evidenceItemId });
        filed.push(`${level} (Carnegie Classification)`);
      }
    } else {
      const rank = qsRank(quoted || text);

      if (rank) {
        const edition = (quoted || text).match(/QS World University Rankings\s*(20\d{2})/i)?.[1];
        await saveInstitution(db, petitionId, userId, profile, request.subject, { world_ranking: `#${rank} (QS World University Rankings${edition ? ` ${edition}` : ""})`, ranking_evidence: evidenceItemId });
        filed.push(`#${rank} in the QS World University Rankings`);
      }
    }
  } else if (request.kind === "scimago_page") {
    const ranking = rows.find((row) => row.id === request.extra?.ranking_row_id);
    const lower = text.toLowerCase();
    const total = request.extra?.total ?? "";

    if (ranking && lower.includes(request.subject.toLowerCase()) && (!total || text.replace(/[,\s]/g, "").includes(total))) {
      const candidates = (() => {
        try {
          return JSON.parse(ranking.values.candidates ?? "[]") as { category: string; evidenceItemId?: string }[];
        } catch {
          return [];
        }
      })().map((candidate) => (candidate.category === ranking.values.category ? { ...candidate, evidenceItemId } : candidate));

      await saveRow(db, petitionId, userId, {
        rowId: ranking.id,
        criterionKey: ranking.criterionKey,
        tableKey: "journal_rankings",
        values: { ...ranking.values, candidates: JSON.stringify(candidates), status: "ok", note: "" },
        evidenceItemIds: [evidenceItemId],
      });
      filed.push(`#${ranking.values.rank} of ${ranking.values.total} in ${ranking.values.category}`);
    }
  } else if (request.kind === "scimago_export") {
    return save(db, petitionId, request, evidenceItemId, { status: "not_found", note: "Scimago needs the category export too: upload the CSV and this PDF in the journal ranking panel.", filed: [] });
  } else if (request.kind === "reference_page") {
    const ids = (request.extra?.reference_ids ?? "").split("|").filter(Boolean);
    const references = STANDARD_REFERENCES.filter((reference) => ids.includes(reference.id));
    const absent = referenceProbes(references).filter((probe) => !quoteOnPage(probe, text));

    if (references.length > 0 && absent.length === 0) {
      const item = (await listEvidence(db, petitionId)).find((entry) => entry.id === evidenceItemId);
      const tags = references.map((reference) => standardReferenceTag(reference.id));

      if (item) await linkEvidenceCriteria(db, item.id, [...new Set([...item.criterionKeys, ...tags])]);
      filed.push("reference");
    }
  } else if (request.kind === "board_page") {
    const board = rows.find((row) => row.id === request.extra?.board_row_id);

    if (board && text.toLowerCase().includes((request.extra?.person ?? "").toLowerCase().split(" ").pop() ?? "")) {
      await saveRow(db, petitionId, userId, {
        rowId: board.id,
        criterionKey: board.criterionKey,
        tableKey: "editorial_boards",
        values: { ...board.values, board_page_url: request.url, found_by: "user_saved_page" },
        evidenceItemIds: [evidenceItemId, ...board.evidenceItemIds.filter((item) => item !== evidenceItemId)],
      });
      filed.push("board page");
    }
  }

  return save(
    db,
    petitionId,
    request,
    evidenceItemId,
    filed.length > 0
      ? { status: "done", note: `Filed: ${filed.join(", ")}.`, filed }
      : {
          status: "not_found",
          note: claudeReadingEnabled() || request.quotes.length > 0 ? "The PDF does not show what was needed. Check it is the right page, or add the sentence yourself." : "Your PDF is in the library, but Elpis needs Claude to look for the sentence in it. Add the sentence yourself in the quotations panel, or run this section again once Claude is set up.",
          filed,
        },
  );
}

async function saveInstitution(
  db: SupabaseClient,
  petitionId: string,
  userId: string,
  profile: { id: string; values: Record<string, string>; evidenceItemIds: string[] } | undefined,
  name: string,
  values: Record<string, string>,
): Promise<void> {
  await saveRow(db, petitionId, userId, {
    rowId: profile?.id,
    criterionKey: "records",
    tableKey: "institutions",
    values: { ...(profile?.values ?? {}), institution: profile?.values.institution ?? name, ...values, source: profile?.values.source || "elpis" },
    evidenceItemIds: profile?.evidenceItemIds ?? [],
  });
}

async function save(db: SupabaseClient, petitionId: string, request: PageRequest, evidenceItemId: string, result: ResolveResult): Promise<ResolveResult> {
  await writeOne(db, petitionId, { ...request, status: result.status, note: result.note, evidenceItemId });

  return result;
}

async function refreshMediaSummary(db: SupabaseClient, petitionId: string, userId: string, pubRowId: string): Promise<void> {
  if (!pubRowId) return;

  const rows = await listRows(db, petitionId);
  const coverage = rows.filter((row) => row.tableKey === "media_coverage" && row.values.pub_row_id === pubRowId);
  const summary = rows.find((row) => row.tableKey === "media_summaries" && row.values.pub_row_id === pubRowId);

  await saveRow(db, petitionId, userId, {
    rowId: summary?.id,
    criterionKey: "records",
    tableKey: "media_summaries",
    values: { ...(summary?.values ?? {}), pub_row_id: pubRowId, outlet_count: String(new Set(coverage.map((row) => (row.values.outlet ?? "").toLowerCase())).size), source: "elpis" },
    evidenceItemIds: [...new Set(coverage.flatMap((row) => row.evidenceItemIds.slice(0, 1)))],
  });
}
