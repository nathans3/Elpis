import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { EvidenceRow } from "@/lib/types";
import { getInputs, listEvidence, listRows, upsertRow, writeAudit } from "@/lib/db/repository";
import {
  quoteFieldsOf,
  quoteSourceEvidenceId,
  verificationKey,
  verificationNoteKey,
} from "@/lib/quotes/fields";
import { getTableSchema } from "@/lib/criteria/registry";
import { verifyQuoteAgainstEvidence } from "@/lib/quotes/verify";
import { validateRow } from "@/lib/validation/schemas";
import { MIRRORED_TABLES, syncRecordMirrors } from "@/lib/records/mirrors";
import { normalizeUserRow } from "@/lib/pipeline/rows";

/**
 * Save one table row the way the user's own saves are checked: normalise,
 * validate against the table schema, make sure every PDF belongs to the
 * petition, check every quotation against the text of its source PDF, then
 * store it and keep the record mirrors in step. Used by the rows API and by
 * the research agents, so an agent's row is held to the same standard.
 */

/** Evidence fields that are also the row's exhibits, in citation order. */
export const ROW_EXHIBIT_FIELDS: Record<string, string[]> = {
  manuscript_reviews: ["completion_pdf", "invitation_pdf"],
  presentations: ["presentation_pdf"],
};

export class RowSaveError extends Error {
  code: string;

  constructor(code: string, message: string) {
    super(message || code);
    this.code = code;
  }
}

export interface RowSaveInput {
  criterionKey: string;
  tableKey: string;
  rowId?: string;
  values: Record<string, string>;
  evidenceItemIds: string[];
}

export async function saveRow(db: SupabaseClient, petitionId: string, actorId: string, input: RowSaveInput): Promise<EvidenceRow> {
    const values = normalizeUserRow(input.tableKey, input.values, input.evidenceItemIds);

    // Named PDFs of a row (a review's completion and invitation emails, a
    // presentation's evidence) are also its exhibits, required one first.
    const named = ROW_EXHIBIT_FIELDS[input.tableKey];

    if (named) {
      input.evidenceItemIds = [...new Set([...named.map((field) => values[field]), ...input.evidenceItemIds].filter((id): id is string => Boolean(id)))];
    }

    const check = validateRow(
      input.criterionKey,
      input.tableKey,
      values,
      input.evidenceItemIds,
      { pdfsOptional: true },
    );

    if (!check.ok) {
      throw new RowSaveError("row_invalid", check.errors.join(","));
    }

    // Evidence slots and row-level evidence must belong to this petition.
    const schema = getTableSchema(input.criterionKey, input.tableKey);
    const petitionEvidence = new Set(
      (await listEvidence(db, petitionId))
        .filter((item) => item.deletedAt === null)
        .map((item) => item.id),
    );
    const referenced = [
      ...input.evidenceItemIds,
      ...(schema?.fields ?? [])
        .filter((field) => field.type === "evidence")
        .map((field) => values[field.id] ?? "")
        .filter(Boolean),
    ];

    if (referenced.some((id) => !petitionEvidence.has(id))) {
      throw new RowSaveError("evidence_not_found", "");
    }

    // Quote fields: check each against the text of its source PDF.
    const quoteFields = quoteFieldsOf(schema);

    if (quoteFields.length > 0) {
      const recordInputs = (await getInputs(db, petitionId)).records;

      for (const field of quoteFields) {
        const text = values[field.id]?.trim();

        if (!text) {
          delete values[verificationKey(field.id)];
          delete values[verificationNoteKey(field.id)];
          continue;
        }

        const sourceId = quoteSourceEvidenceId(field, values, input.evidenceItemIds, recordInputs);
        // A quote from a previous decision may be in any of them.
        const decisionIds =
          field.quote?.source.kind === "prior_decision"
            ? [...new Set([sourceId, ...(recordInputs?.prior_decisions ?? "").split(",")].map((id) => (id ?? "").trim()).filter(Boolean))]
            : [];
        let result = sourceId
          ? await verifyQuoteAgainstEvidence(db, petitionId, sourceId, text)
          : {
              status: "pending" as const,
              note:
                field.quote?.source.kind === "prior_decision"
                  ? "Attach the previous USCIS decision in Your record so this quote can be checked."
                  : "Attach the source PDF to this row so the quote can be checked.",
            };
        for (const otherId of decisionIds.slice(1)) {
          if (result.status === "verified") break;

          const other = await verifyQuoteAgainstEvidence(db, petitionId, otherId, text);

          if (other.status === "verified") result = other;
        }

        values[verificationKey(field.id)] = result.status;
        values[verificationNoteKey(field.id)] = result.note;
      }
    }

    if (input.tableKey === "quotes" && values.quote && values.source_evidence) {
      const result = await verifyQuoteAgainstEvidence(
        db,
        petitionId,
        values.source_evidence,
        values.quote,
      );
      values.verification = result.status;
      values.verification_note = result.note;
    }

    const existing = await listRows(
      db,
      petitionId,
      input.criterionKey,
    );
    const sameTable = existing.filter(
      (row) => row.tableKey === input.tableKey,
    );
    const rowIndex = input.rowId
      ? sameTable.find((row) => row.id === input.rowId)?.rowIndex ?? 0
      : sameTable.length;

    const row = await upsertRow(db, {
      rowId: input.rowId,
      petitionId: petitionId,
      criterionKey: input.criterionKey,
      tableKey: input.tableKey,
      rowIndex,
      values,
      evidenceItemIds: input.evidenceItemIds,
    });

    await writeAudit(db, {
      petitionId: petitionId,
      actorId: actorId,
      action: "row.upsert",
      detail: { criterionKey: input.criterionKey, rowId: row.id },
    });

    if (MIRRORED_TABLES.has(row.tableKey)) {
      await syncRecordMirrors(db, petitionId);
    }

    return row;
}
