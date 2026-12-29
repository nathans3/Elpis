import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { getInputs, listRows, setInputs, upsertRow } from "@/lib/db/repository";

/**
 * Recommendation letters and previous USCIS decisions are tables (there can be
 * several of each). The cover letter reads them through the profile record, so
 * after either table changes this copies the summary into inputs.records:
 *   has_recommendation_letters, recommendation_letters (evidence ids)
 *   prior_decision / prior_officer_id (the first decision, older readers)
 *   prior_decisions, prior_officer_ids (all of them)
 */
export const MIRRORED_TABLES = new Set(["recommendation_letters", "prior_petitions"]);

export async function syncRecordMirrors(db: SupabaseClient, petitionId: string): Promise<void> {
  const [rows, inputs] = await Promise.all([listRows(db, petitionId), getInputs(db, petitionId)]);
  const records = { ...(inputs.records ?? {}) };
  const letters = rows.filter((row) => row.tableKey === "recommendation_letters").sort((a, b) => a.rowIndex - b.rowIndex);
  const decisions = rows.filter((row) => row.tableKey === "prior_petitions").sort((a, b) => a.rowIndex - b.rowIndex);
  const letterIds = letters.flatMap((row) => row.evidenceItemIds);
  const decisionIds = decisions.flatMap((row) => row.evidenceItemIds.slice(0, 1));
  const officers = [...new Set(decisions.map((row) => (row.values.officer_id ?? "").trim()).filter(Boolean))];
  const next = { ...records };

  next.recommendation_letters = letterIds.join(",");
  // Derived from the table only (there is no checkbox any more).
  next.has_recommendation_letters = letters.length > 0 ? "yes" : "";

  if (decisions.length > 0) {
    next.prior_decisions = decisionIds.join(",");
    next.prior_officer_ids = officers.join(",");
    next.prior_decision = decisionIds[0] ?? "";
    next.prior_officer_id = officers[0] ?? "";
  } else if (records.prior_decisions !== undefined) {
    // The last decision was removed.
    next.prior_decisions = "";
    next.prior_officer_ids = "";
    next.prior_decision = "";
    next.prior_officer_id = "";
  }

  const changed = Object.keys(next).some((key) => (next[key] ?? "") !== (records[key] ?? ""));

  if (changed) {
    await setInputs(db, petitionId, "records", next);
  }
}

/**
 * Petitions made before decisions were a table kept one decision PDF and one
 * officer ID on the profile. Move that pair into the table once.
 */
export async function upgradeLegacyPriorDecision(db: SupabaseClient, petitionId: string): Promise<void> {
  const [rows, inputs] = await Promise.all([listRows(db, petitionId), getInputs(db, petitionId)]);
  const records = inputs.records ?? {};

  if (!records.prior_decision || records.prior_decisions !== undefined || rows.some((row) => row.tableKey === "prior_petitions")) {
    return;
  }

  await upsertRow(db, {
    petitionId,
    criterionKey: "records",
    tableKey: "prior_petitions",
    rowIndex: 0,
    values: { officer_id: records.prior_officer_id ?? "", form: "", receipt_number: "", decision_date: "", outcome: "", autofilled: "" },
    evidenceItemIds: [records.prior_decision],
  });
  await syncRecordMirrors(db, petitionId);
}
