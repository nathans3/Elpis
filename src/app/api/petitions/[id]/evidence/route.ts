import { createHash } from "node:crypto";
import { requirePetitionOwner } from "@/lib/auth";
import {
  getInputs,
  insertEvidence,
  listEvidence,
  setInputs,
  nextOrderIndex,
  writeAudit,
} from "@/lib/db/repository";
import { validatePdf } from "@/lib/validation/pdf";
import { scanEvidence } from "@/lib/security/scan";
import { serverEnv } from "@/lib/env";
import { badRequest, fail, guard, ok, unauthorized } from "@/lib/api/respond";
import { readDocument, type DocReading } from "@/lib/documents/read";
import { DOC_CHECKS_KEY, isDocKind } from "@/lib/documents/kinds";
import { resolveCvPapers } from "@/lib/pipeline/idconv";

/** Careful reading (and a second pass over CVs) can take a few minutes. */
export const maxDuration = 300;

export async function GET(
  _request: Request,
  { params }: { params: { id: string } },
) {
  return guard(async () => {
    const auth = await requirePetitionOwner(params.id);

    if (!auth) {
      return unauthorized();
    }

    const evidence = await listEvidence(auth.db, params.id);

    return ok(evidence.filter((item) => item.deletedAt === null));
  });
}

export async function POST(
  request: Request,
  { params }: { params: { id: string } },
) {
  return guard(async () => {
    const auth = await requirePetitionOwner(params.id);

    if (!auth) {
      return unauthorized();
    }

    const form = await request.formData().catch(() => null);
    const file = form?.get("file");
    const title = (form?.get("title") as string | null)?.trim();
    const criterionKeysRaw = (form?.get("criterionKeys") as string | null) ?? "";
    const expectedRaw = (form?.get("expectedKind") as string | null) ?? "";
    const expected = isDocKind(expectedRaw) ? expectedRaw : null;
    const shouldRead = expected !== null || form?.get("read") === "1";

    if (!(file instanceof File)) {
      return badRequest("missing_file");
    }

    const bytes = new Uint8Array(await file.arrayBuffer());

    const validation = validatePdf({
      declaredMime: file.type,
      byteSize: bytes.byteLength,
      header: bytes.subarray(0, 8),
      maxBytes: serverEnv.maxEvidenceBytes,
    });

    if (!validation.ok) {
      return fail(validation.errorCode ?? "invalid_pdf", 422);
    }

    const scan = await scanEvidence(bytes);

    if (!scan.clean) {
      return fail(`scan_failed_${scan.reason}`, 422);
    }

    const checksum = createHash("sha256").update(bytes).digest("hex");
    const orderIndex = await nextOrderIndex(auth.db, params.id);
    const criterionKeys = criterionKeysRaw
      .split(",")
      .map((key) => key.trim())
      .filter(Boolean);

    // Path convention "{petition_id}/{filename}" is enforced by storage RLS.
    const objectName = `${params.id}/${checksum}.pdf`;

    const { error: uploadError } = await auth.db.storage
      .from(serverEnv.evidenceBucket)
      .upload(objectName, bytes, {
        contentType: "application/pdf",
        upsert: true,
      });

    if (uploadError) {
      return fail("upload_failed", 502, uploadError.message);
    }

    const item = await insertEvidence(auth.db, {
      petitionId: params.id,
      title: title && title.length > 0 ? title : file.name.replace(/\.pdf$/i, ""),
      orderIndex,
      source: "user_upload",
      storagePath: objectName,
      byteSize: bytes.byteLength,
      checksum,
      criterionKeys,
      scanClean: true,
      verificationStatus: "verified",
    });

    await writeAudit(auth.db, {
      petitionId: params.id,
      actorId: auth.userId,
      action: "evidence.upload",
      detail: { evidenceId: item.id, bytes: bytes.byteLength },
    });

    // Read the document: is it the kind this slot expects, and what does it say?
    let reading: DocReading | null = null;

    if (shouldRead) {
      try {
        reading = await readDocument(bytes, expected);

        if (reading.check.kind === "cv" || expected === "cv") {
          // Every paper on the CV becomes a PMID where PubMed has it: written
          // PMIDs, then DOIs/PMCIDs, then a careful title match.
          const resolved = await resolveCvPapers(reading.fields.publications, reading.fields.dois, reading.fields.pmcids, reading.fields.pmids);
          reading.fields.pmids = [...new Set([...reading.fields.pmids, ...resolved.pmids])];
          reading.fields.publications = resolved.papers;
          reading.fields.unfoundPublications = resolved.unfound;
        }

        const inputs = await getInputs(auth.db, params.id);
        await setInputs(auth.db, params.id, DOC_CHECKS_KEY, {
          ...(inputs[DOC_CHECKS_KEY] ?? {}),
          [item.id]: JSON.stringify(reading.check),
        });
      } catch (error) {
        console.error("[evidence] reading the upload failed:", error instanceof Error ? error.message : error);
        reading = null;
      }
    }

    return ok({ ...item, reading }, { status: 201 });
  });
}
