import type { EvidenceItem, EvidenceRow } from "@/lib/types";

let counter = 0;

/** Deterministic id generator for tests. */
export function id(prefix = "e"): string {
  counter += 1;

  return `${prefix}-${counter.toString().padStart(4, "0")}`;
}

export function evidence(overrides: Partial<EvidenceItem> = {}): EvidenceItem {
  return {
    id: overrides.id ?? id("ev"),
    petitionId: overrides.petitionId ?? "pet-1",
    title: overrides.title ?? "Evidence",
    orderIndex: overrides.orderIndex ?? 0,
    source: overrides.source ?? "user_upload",
    storagePath: overrides.storagePath ?? "pet-1/x.pdf",
    mimeType: overrides.mimeType ?? "application/pdf",
    byteSize: overrides.byteSize ?? 1024,
    checksum: overrides.checksum ?? "abc",
    extractionDate: overrides.extractionDate ?? null,
    verificationStatus: overrides.verificationStatus ?? "verified",
    scanClean: overrides.scanClean ?? true,
    criterionKeys: overrides.criterionKeys ?? [],
    researchMeta: overrides.researchMeta ?? null,
    deletedAt: overrides.deletedAt ?? null,
  };
}

export function row(overrides: Partial<EvidenceRow> = {}): EvidenceRow {
  return {
    id: overrides.id ?? id("row"),
    petitionId: overrides.petitionId ?? "pet-1",
    criterionKey: overrides.criterionKey ?? "judging",
    tableKey: overrides.tableKey ?? "manuscript_reviews",
    rowIndex: overrides.rowIndex ?? 0,
    values: overrides.values ?? {},
    evidenceItemIds: overrides.evidenceItemIds ?? [],
  };
}
