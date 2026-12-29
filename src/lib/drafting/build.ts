import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { DraftInput } from "./context";
import { groupRowsByTable } from "./context";
import {
  getInputs,
  getProfile,
  listEvidence,
  listRows,
} from "@/lib/db/repository";
import { resolveApplicantRecord, toApplicantProfile } from "@/lib/records/profile";

/**
 * Assemble the grounded DraftInput for a criterion straight from the database.
 * Everything here comes from petitioner-owned rows (RLS enforced), so the
 * drafting engine only ever phrases facts the user supplied or approved.
 */
export async function buildDraftInput(
  db: SupabaseClient,
  userId: string,
  petitionId: string,
  criterionKey: string,
): Promise<DraftInput> {
  const [profile, inputsByCriterion, rows, evidence] = await Promise.all([
    getProfile(db, userId),
    getInputs(db, petitionId),
    listRows(db, petitionId),
    listEvidence(db, petitionId),
  ]);

  const criterionInputs = inputsByCriterion[criterionKey] ?? {};
  const record = resolveApplicantRecord(inputsByCriterion, profile);

  return {
    criterionKey,
    profile: toApplicantProfile(record),
    inputs: criterionInputs,
    rowsByTable: groupRowsByTable(rows),
    evidence: evidence.filter((item) => item.deletedAt === null),
  };
}
