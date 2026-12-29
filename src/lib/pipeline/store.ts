import "server-only";
import { createHash } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { EvidenceItem, ResearchProvenance } from "@/lib/types";
import { insertEvidence, nextOrderIndex } from "@/lib/db/repository";
import { serverEnv } from "@/lib/env";
import { scanEvidence } from "@/lib/security/scan";
import { PDF_MIME, validatePdf } from "@/lib/validation/pdf";

/**
 * Store a PDF the pipeline generated (e.g. a printed Scimago ranking page)
 * through the same checks as a user upload: PDF signature, size limit and the
 * malware-scan boundary, then private storage + an evidence item.
 */
export async function storeGeneratedPdf(
  db: SupabaseClient,
  input: {
    petitionId: string;
    bytes: Uint8Array;
    title: string;
    criterionKeys: string[];
    researchMeta: ResearchProvenance;
  },
): Promise<EvidenceItem> {
  const validation = validatePdf({
    declaredMime: PDF_MIME,
    byteSize: input.bytes.byteLength,
    header: input.bytes.subarray(0, 8),
    maxBytes: serverEnv.maxEvidenceBytes,
  });

  if (!validation.ok) {
    throw new Error(validation.errorCode ?? "invalid_pdf");
  }

  const scan = await scanEvidence(input.bytes);

  if (!scan.clean) {
    throw new Error(`scan_failed_${scan.reason}`);
  }

  const checksum = createHash("sha256").update(input.bytes).digest("hex");
  const objectName = `${input.petitionId}/${checksum}.pdf`;
  const { error } = await db.storage
    .from(serverEnv.evidenceBucket)
    .upload(objectName, input.bytes, { contentType: PDF_MIME, upsert: true });

  if (error) {
    throw new Error(`upload_failed: ${error.message}`);
  }

  return insertEvidence(db, {
    petitionId: input.petitionId,
    title: input.title,
    orderIndex: await nextOrderIndex(db, input.petitionId),
    source: "agent_research",
    storagePath: objectName,
    byteSize: input.bytes.byteLength,
    checksum,
    criterionKeys: input.criterionKeys,
    researchMeta: input.researchMeta,
    verificationStatus: "unverified",
    scanClean: true,
    extractionDate: input.researchMeta.retrievedAt.slice(0, 10),
  });
}
