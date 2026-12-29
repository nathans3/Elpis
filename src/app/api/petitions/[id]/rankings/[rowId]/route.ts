import { z } from "zod";
import { requirePetitionOwner } from "@/lib/auth";
import {
  getInputs,
  listEvidence,
  listRows,
  setInputs,
  upsertRow,
  writeAudit,
} from "@/lib/db/repository";
import { runAgentJobs } from "@/lib/agents/runner";
import { PIPELINE_STATUS_KEY, overallState, readStatus } from "@/lib/pipeline/status";
import { uniqueJournals } from "@/lib/pipeline/views";
import { badRequest, fail, guard, notFound, ok, unauthorized } from "@/lib/api/respond";
import { applyCandidates, mergeCandidate, readCandidates } from "@/lib/pipeline/rankings";
import {
  findInList,
  parseScimagoExport,
  type RankingCandidate,
} from "@/lib/pipeline/scimago";
import { formatIssn, normalizeIssn } from "@/lib/pipeline/text";

const bodySchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("csv"),
    csv: z.string().min(1).max(5_000_000),
    /** Needed only when the category cannot be read from the export. */
    category: z.string().max(300).optional(),
    /** Lets the user identify the journal when no PMID supplied an ISSN. */
    issn: z.string().max(20).optional(),
  }),
  z.object({
    action: z.literal("manual"),
    category: z.string().min(1).max(300),
    year: z.string().regex(/^(19|20)\d{2}$/),
    rank: z.number().int().min(1),
    total: z.number().int().min(1),
  }),
  z.object({
    action: z.literal("attach"),
    evidenceItemId: z.string().uuid(),
    category: z.string().min(1).max(300),
    year: z.string().regex(/^(19|20)\d{2}$/),
  }),
]);

/**
 * Complete a journal ranking without automated Scimago access: upload the
 * category ranking export (rank and total are computed from it), enter the
 * numbers by hand, or attach the printed ranking page for a category.
 */
export async function POST(
  request: Request,
  { params }: { params: { id: string; rowId: string } },
) {
  return guard(async () => {
    const auth = await requirePetitionOwner(params.id);

    if (!auth) {
      return unauthorized();
    }

    const parsed = bodySchema.safeParse(await request.json().catch(() => null));

    if (!parsed.success) {
      return badRequest("invalid_ranking");
    }

    const rows = await listRows(auth.db, params.id);
    const row = rows.find(
      (entry) => entry.id === params.rowId && entry.tableKey === "journal_rankings",
    );

    if (!row) {
      return notFound();
    }

    const inputs = await getInputs(auth.db, params.id);
    const discipline = inputs.authorship?.discipline_area?.trim() ?? "";
    let candidates = readCandidates(row);
    const baseValues: Record<string, string> = { ...row.values };
    const body = parsed.data;

    if (body.action === "csv") {
      let list;

      try {
        list = parseScimagoExport(body.csv);
      } catch (error) {
        return fail(error instanceof Error ? error.message : "not_scimago_export", 422);
      }

      if (list.warnings.includes("single_country")) {
        return fail("filtered_by_country", 422);
      }

      if (!list.year) {
        return fail("year_missing", 422);
      }

      const category = list.inferredCategory ?? body.category?.trim() ?? "";

      if (!category) {
        return fail("category_required", 422);
      }

      const typedIssn = normalizeIssn(body.issn ?? "");

      if (body.issn && !typedIssn) {
        return fail("invalid_issn", 422);
      }

      if (typedIssn) {
        baseValues.issn = formatIssn(typedIssn);
      }

      const position = findInList(list, {
        issns: [normalizeIssn(baseValues.issn ?? "")].filter(Boolean),
        name: row.values.journal ?? "",
      });

      if (!position) {
        return fail("journal_not_in_list", 422);
      }

      const candidate: RankingCandidate = {
        category,
        year: list.year,
        rank: position.rank,
        total: position.total,
        method: "csv",
        listTitle: position.title,
        warnings: list.warnings,
      };
      candidates = mergeCandidate(candidates, candidate);
    }

    if (body.action === "manual") {
      if (body.rank > body.total) {
        return fail("rank_exceeds_total", 422);
      }

      candidates = mergeCandidate(candidates, {
        category: body.category.trim(),
        year: body.year,
        rank: body.rank,
        total: body.total,
        method: "manual",
      });
    }

    if (body.action === "attach") {
      const evidence = await listEvidence(auth.db, params.id);
      const item = evidence.find(
        (entry) => entry.id === body.evidenceItemId && entry.deletedAt === null,
      );

      if (!item) {
        return fail("evidence_not_found", 404);
      }

      const key = `${body.category.trim().toLowerCase()}|${body.year}`;
      const target = candidates.find(
        (c) => `${c.category.trim().toLowerCase()}|${c.year}` === key,
      );

      if (!target) {
        return fail("candidate_not_found", 404);
      }

      candidates = candidates.map((c) =>
        c === target ? { ...c, evidenceItemId: item.id } : c,
      );
    }

    const next = applyCandidates(baseValues, candidates, discipline, {
      status: "needs_input",
      note: row.values.note,
      url: row.values.scimago_url,
    });

    const saved = await upsertRow(auth.db, {
      rowId: row.id,
      petitionId: params.id,
      criterionKey: "authorship",
      tableKey: "journal_rankings",
      rowIndex: row.rowIndex,
      values: { ...next.values, source: "user" },
      evidenceItemIds: next.evidenceItemIds,
    });

    // Keep the status bar and the saved drafts in step with the new ranking.
    const status = readStatus(inputs[PIPELINE_STATUS_KEY]);

    if (status && status.state !== "processing") {
      const latest = rows.map((entry) => (entry.id === saved.id ? saved : entry));
      const journals = uniqueJournals(
        latest
          .filter((entry) => entry.tableKey === "publications" || entry.tableKey === "manuscript_reviews")
          .map((entry) => ({ ...entry, tableKey: "publications" })),
      );
      const byKey = new Map(
        latest
          .filter((entry) => entry.tableKey === "journal_rankings")
          .map((entry) => [entry.values.journal_key ?? "", entry]),
      );
      const pending = journals.filter((journal) => byKey.get(journal.key)?.values.status !== "ok").length;

      status.rankingsNeedingInput = pending;
      status.steps.rankings = {
        state: pending > 0 ? "needs_review" : "done",
        message:
          pending > 0
            ? `${journals.length - pending} of ${journals.length} journals ranked; ${pending} need your input.`
            : `All ${journals.length} journals ranked with evidence.`,
      };
      status.state = overallState(status.steps);
      await setInputs(auth.db, params.id, PIPELINE_STATUS_KEY, { status: JSON.stringify(status) });
    }

    await runAgentJobs(auth.db, {
      petitionId: params.id,
      userId: auth.userId,
      criterionKey: "top_of_field",
      scope: "section",
    });

    await writeAudit(auth.db, {
      petitionId: params.id,
      actorId: auth.userId,
      action: `ranking.${body.action}`,
      detail: { rowId: row.id, journal: row.values.journal ?? "" },
    });

    return ok(saved);
  });
}
