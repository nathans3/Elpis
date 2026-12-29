import type {
  EvidenceItem,
  EvidenceRow,
  SectionDraft,
} from "@/lib/types";

/** Map a raw evidence_items row into the domain EvidenceItem shape. */
export function toEvidenceItem(row: Record<string, unknown>): EvidenceItem {
  return {
    id: row.id as string,
    petitionId: row.petition_id as string,
    title: row.title as string,
    orderIndex: (row.order_index as number) ?? 0,
    source: row.source as EvidenceItem["source"],
    storagePath: (row.storage_path as string | null) ?? null,
    mimeType: (row.mime_type as string) ?? "application/pdf",
    byteSize: Number(row.byte_size ?? 0),
    checksum: (row.checksum as string | null) ?? null,
    extractionDate: (row.extraction_date as string | null) ?? null,
    verificationStatus:
      (row.verification_status as EvidenceItem["verificationStatus"]) ??
      "unverified",
    scanClean: Boolean(row.scan_clean),
    criterionKeys: (row.criterion_keys as string[] | null) ?? [],
    researchMeta:
      (row.research_meta as EvidenceItem["researchMeta"] | null) ?? null,
    deletedAt: (row.deleted_at as string | null) ?? null,
  };
}

export function toEvidenceRow(row: Record<string, unknown>): EvidenceRow {
  return {
    id: row.id as string,
    petitionId: row.petition_id as string,
    criterionKey: row.criterion_key as string,
    tableKey: row.table_key as string,
    rowIndex: (row.row_index as number) ?? 0,
    values: (row.values as Record<string, string>) ?? {},
    evidenceItemIds: (row.evidence_item_ids as string[] | null) ?? [],
  };
}

export function toSectionDraft(row: Record<string, unknown>): SectionDraft {
  return {
    criterionKey: row.criterion_key as string,
    status: row.status as SectionDraft["status"],
    blocks: (row.blocks as SectionDraft["blocks"]) ?? [],
    warnings: (row.warnings as SectionDraft["warnings"]) ?? [],
    generatorVersion: (row.generator_version as string) ?? "",
  };
}
