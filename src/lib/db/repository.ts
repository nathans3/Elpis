import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type {
  EvidenceItem,
  EvidenceRow,
  SectionDraft,
} from "@/lib/types";
import { toEvidenceItem, toEvidenceRow, toSectionDraft } from "./mappers";

/**
 * Data-access layer. All functions take an already-authenticated Supabase
 * client so Row-Level Security applies; there is no ambient trust here.
 */

export interface PetitionRecord {
  id: string;
  ownerId: string;
  title: string;
  locale: "en";
  status: string;
}

export async function listPetitions(
  db: SupabaseClient,
): Promise<PetitionRecord[]> {
  const { data, error } = await db
    .from("petitions")
    .select("id, owner_id, title, locale, status")
    .order("created_at", { ascending: false });

  if (error) {
    throw error;
  }

  return (data ?? []).map((row) => ({
    id: row.id,
    ownerId: row.owner_id,
    title: row.title,
    locale: row.locale,
    status: row.status,
  }));
}

export async function getPetition(
  db: SupabaseClient,
  id: string,
): Promise<PetitionRecord | null> {
  const { data, error } = await db
    .from("petitions")
    .select("id, owner_id, title, locale, status")
    .eq("id", id)
    .maybeSingle();

  if (error) {
    throw error;
  }

  if (!data) {
    return null;
  }

  return {
    id: data.id,
    ownerId: data.owner_id,
    title: data.title,
    locale: data.locale,
    status: data.status,
  };
}

export async function createPetition(
  db: SupabaseClient,
  ownerId: string,
  title: string,
  locale: "en",
): Promise<PetitionRecord> {
  const { data, error } = await db
    .from("petitions")
    .insert({ owner_id: ownerId, title, locale })
    .select("id, owner_id, title, locale, status")
    .single();

  if (error) {
    throw error;
  }

  return {
    id: data.id,
    ownerId: data.owner_id,
    title: data.title,
    locale: data.locale,
    status: data.status,
  };
}

export interface ProfileRecord {
  fullName: string;
  field: string;
  locale: "en";
}

export async function getProfile(
  db: SupabaseClient,
  userId: string,
): Promise<ProfileRecord | null> {
  const { data, error } = await db
    .from("profiles")
    .select("full_name, field, locale")
    .eq("id", userId)
    .maybeSingle();

  if (error) {
    throw error;
  }

  if (!data) {
    return null;
  }

  return {
    fullName: data.full_name ?? "",
    field: data.field ?? "",
    locale: "en",
  };
}

export async function upsertProfile(
  db: SupabaseClient,
  userId: string,
  values: { fullName?: string; field?: string; locale?: "en" },
): Promise<void> {
  const payload: Record<string, unknown> = { id: userId };

  if (values.fullName !== undefined) {
    payload.full_name = values.fullName;
  }

  if (values.field !== undefined) {
    payload.field = values.field;
  }

  if (values.locale !== undefined) {
    payload.locale = values.locale;
  }

  const { error } = await db.from("profiles").upsert(payload);

  if (error) {
    throw error;
  }
}

export async function listEvidence(
  db: SupabaseClient,
  petitionId: string,
): Promise<EvidenceItem[]> {
  const { data, error } = await db
    .from("evidence_items")
    .select("*")
    .eq("petition_id", petitionId)
    .order("order_index", { ascending: true });

  if (error) {
    throw error;
  }

  return (data ?? []).map(toEvidenceItem);
}

export async function nextOrderIndex(
  db: SupabaseClient,
  petitionId: string,
): Promise<number> {
  const { data, error } = await db
    .from("evidence_items")
    .select("order_index")
    .eq("petition_id", petitionId)
    .order("order_index", { ascending: false })
    .limit(1);

  if (error) {
    throw error;
  }

  const top = data?.[0]?.order_index;

  return typeof top === "number" ? top + 1 : 0;
}

export async function insertEvidence(
  db: SupabaseClient,
  input: {
    petitionId: string;
    title: string;
    orderIndex: number;
    source: EvidenceItem["source"];
    storagePath: string | null;
    byteSize: number;
    checksum: string | null;
    criterionKeys: string[];
    researchMeta?: EvidenceItem["researchMeta"];
    verificationStatus?: EvidenceItem["verificationStatus"];
    scanClean?: boolean;
    extractionDate?: string | null;
  },
): Promise<EvidenceItem> {
  const { data, error } = await db
    .from("evidence_items")
    .insert({
      petition_id: input.petitionId,
      title: input.title,
      order_index: input.orderIndex,
      source: input.source,
      storage_path: input.storagePath,
      byte_size: input.byteSize,
      checksum: input.checksum,
      criterion_keys: input.criterionKeys,
      research_meta: input.researchMeta ?? null,
      verification_status: input.verificationStatus ?? "unverified",
      scan_clean: input.scanClean ?? false,
      extraction_date: input.extractionDate ?? null,
    })
    .select("*")
    .single();

  if (error) {
    throw error;
  }

  return toEvidenceItem(data);
}

export async function renameEvidence(
  db: SupabaseClient,
  id: string,
  title: string,
): Promise<void> {
  const { error } = await db
    .from("evidence_items")
    .update({ title })
    .eq("id", id);

  if (error) {
    throw error;
  }
}

export async function linkEvidenceCriteria(
  db: SupabaseClient,
  id: string,
  criterionKeys: string[],
): Promise<void> {
  const { error } = await db
    .from("evidence_items")
    .update({ criterion_keys: criterionKeys })
    .eq("id", id);

  if (error) {
    throw error;
  }
}

export async function softDeleteEvidence(
  db: SupabaseClient,
  id: string,
): Promise<void> {
  const { error } = await db
    .from("evidence_items")
    .update({ deleted_at: new Date().toISOString() })
    .eq("id", id);

  if (error) {
    throw error;
  }
}

export async function applyOrder(
  db: SupabaseClient,
  updates: { id: string; orderIndex: number }[],
): Promise<void> {
  for (const update of updates) {
    const { error } = await db
      .from("evidence_items")
      .update({ order_index: update.orderIndex })
      .eq("id", update.id);

    if (error) {
      throw error;
    }
  }
}

export async function listRows(
  db: SupabaseClient,
  petitionId: string,
  criterionKey?: string,
): Promise<EvidenceRow[]> {
  let query = db
    .from("evidence_rows")
    .select("*")
    .eq("petition_id", petitionId);

  if (criterionKey) {
    query = query.eq("criterion_key", criterionKey);
  }

  const { data, error } = await query.order("row_index", { ascending: true });

  if (error) {
    throw error;
  }

  return (data ?? []).map(toEvidenceRow);
}

export async function upsertRow(
  db: SupabaseClient,
  input: {
    rowId?: string;
    petitionId: string;
    criterionKey: string;
    tableKey: string;
    rowIndex: number;
    values: Record<string, string>;
    evidenceItemIds: string[];
  },
): Promise<EvidenceRow> {
  const payload = {
    petition_id: input.petitionId,
    criterion_key: input.criterionKey,
    table_key: input.tableKey,
    row_index: input.rowIndex,
    values: input.values,
    evidence_item_ids: input.evidenceItemIds,
  };

  const query = input.rowId
    ? db.from("evidence_rows").update(payload).eq("id", input.rowId)
    : db.from("evidence_rows").insert(payload);

  const { data, error } = await query.select("*").single();

  if (error) {
    throw error;
  }

  return toEvidenceRow(data);
}

/**
 * Permanently delete a petition and everything in it: rows, inputs, drafts,
 * evidence records, audit entries and stored files. (The database cascades
 * too; deleting children explicitly also covers the local demo store.)
 */
export async function deletePetition(db: SupabaseClient, petitionId: string, bucket: string): Promise<void> {
  const [{ data: items }, { data: rows }] = await Promise.all([
    db.from("evidence_items").select("storage_path").eq("petition_id", petitionId),
    db.from("evidence_rows").select("values").eq("petition_id", petitionId),
  ]);
  const paths = [
    ...(items ?? []).map((item: { storage_path: string | null }) => item.storage_path),
    // Uploaded figure screenshots and logos live under "{petition}/figures/".
    ...(rows ?? []).flatMap((row: { values: Record<string, string> | null }) =>
      Object.values(row.values ?? {}).filter((value) => typeof value === "string" && value.startsWith(`${petitionId}/figures/`)),
    ),
  ].filter((path): path is string => Boolean(path) && path!.startsWith(`${petitionId}/`));

  for (const table of ["evidence_rows", "criterion_inputs", "section_drafts", "evidence_items", "audit_logs"]) {
    const { error } = await db.from(table).delete().eq("petition_id", petitionId);

    if (error) {
      throw error;
    }
  }

  const { error } = await db.from("petitions").delete().eq("id", petitionId);

  if (error) {
    throw error;
  }

  // Files last: a failed file cleanup must not leave a half-deleted petition.
  if (paths.length > 0) {
    await db.storage.from(bucket).remove([...new Set(paths)]).catch(() => undefined);
  }
}

export async function deleteRow(
  db: SupabaseClient,
  rowId: string,
): Promise<void> {
  const { error } = await db.from("evidence_rows").delete().eq("id", rowId);

  if (error) {
    throw error;
  }
}

export async function getInputs(
  db: SupabaseClient,
  petitionId: string,
): Promise<Record<string, Record<string, string>>> {
  const { data, error } = await db
    .from("criterion_inputs")
    .select("criterion_key, values")
    .eq("petition_id", petitionId);

  if (error) {
    throw error;
  }

  const result: Record<string, Record<string, string>> = {};

  for (const row of data ?? []) {
    result[row.criterion_key] = (row.values as Record<string, string>) ?? {};
  }

  return result;
}

export async function setInputs(
  db: SupabaseClient,
  petitionId: string,
  criterionKey: string,
  values: Record<string, string>,
): Promise<void> {
  const { error } = await db.from("criterion_inputs").upsert({
    petition_id: petitionId,
    criterion_key: criterionKey,
    values,
    updated_at: new Date().toISOString(),
  });

  if (error) {
    throw error;
  }
}

export async function listDrafts(
  db: SupabaseClient,
  petitionId: string,
): Promise<SectionDraft[]> {
  const { data, error } = await db
    .from("section_drafts")
    .select("*")
    .eq("petition_id", petitionId);

  if (error) {
    throw error;
  }

  return (data ?? []).map(toSectionDraft);
}

export async function saveDraft(
  db: SupabaseClient,
  petitionId: string,
  draft: SectionDraft,
): Promise<void> {
  const { error } = await db.from("section_drafts").upsert({
    petition_id: petitionId,
    criterion_key: draft.criterionKey,
    status: draft.status,
    blocks: draft.blocks,
    warnings: draft.warnings,
    generator_version: draft.generatorVersion,
    updated_at: new Date().toISOString(),
  });

  if (error) {
    throw error;
  }
}

export async function writeAudit(
  db: SupabaseClient,
  input: {
    petitionId: string | null;
    actorId: string | null;
    action: string;
    detail?: Record<string, unknown>;
  },
): Promise<void> {
  const { error } = await db.from("audit_logs").insert({
    petition_id: input.petitionId,
    actor_id: input.actorId,
    action: input.action,
    detail: input.detail ?? {},
  });

  if (error) {
    // Auditing must not crash the primary operation, but we surface it in logs.
    console.error("audit_write_failed", input.action, error.message);
  }
}
