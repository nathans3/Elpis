import { createHash } from "node:crypto";
import { requirePetitionOwner } from "@/lib/auth";
import { writeAudit } from "@/lib/db/repository";
import { serverEnv } from "@/lib/env";
import { figurePathOk, imageInfo, validateFigureImage } from "@/lib/figures/image";
import { badRequest, fail, guard, notFound, ok, unauthorized } from "@/lib/api/respond";

/** Screenshots are small; 10 MB is plenty for a full-page capture. */
const MAX_FIGURE_BYTES = 10 * 1024 * 1024;

/**
 * Upload a PNG/JPEG figure screenshot into private storage
 * ("{petition_id}/figures/{sha256}.{ext}"). Figures are not exhibits.
 */
export async function POST(request: Request, { params }: { params: { id: string } }) {
  return guard(async () => {
    const auth = await requirePetitionOwner(params.id);

    if (!auth) {
      return unauthorized();
    }

    const form = await request.formData().catch(() => null);
    const file = form?.get("file");

    if (!(file instanceof File)) {
      return badRequest("missing_file");
    }

    const bytes = new Uint8Array(await file.arrayBuffer());
    const validation = validateFigureImage(bytes, file.type, MAX_FIGURE_BYTES);

    if (!validation.ok) {
      return fail(validation.error, 422);
    }

    const checksum = createHash("sha256").update(bytes).digest("hex");
    const ext = validation.info.mime === "image/png" ? "png" : "jpg";
    const objectName = `${params.id}/figures/${checksum}.${ext}`;
    const { error } = await auth.db.storage
      .from(serverEnv.evidenceBucket)
      .upload(objectName, bytes, { contentType: validation.info.mime, upsert: true });

    if (error) {
      return fail("upload_failed", 502, error.message);
    }

    await writeAudit(auth.db, {
      petitionId: params.id,
      actorId: auth.userId,
      action: "figure.upload",
      detail: { bytes: bytes.byteLength, width: validation.info.width, height: validation.info.height },
    });

    return ok({ storagePath: objectName, ...validation.info }, { status: 201 });
  });
}

/** Stream one figure image to its owner (used by the live preview). */
export async function GET(request: Request, { params }: { params: { id: string } }) {
  return guard(async () => {
    const auth = await requirePetitionOwner(params.id);

    if (!auth) {
      return unauthorized();
    }

    const storagePath = new URL(request.url).searchParams.get("path") ?? "";

    if (!figurePathOk(params.id, storagePath)) {
      return badRequest("bad_path");
    }

    const { data, error } = await auth.db.storage.from(serverEnv.evidenceBucket).download(storagePath);

    if (error || !data) {
      return notFound();
    }

    const bytes = new Uint8Array(await data.arrayBuffer());
    const info = imageInfo(bytes);

    if (!info) {
      return notFound();
    }

    return new Response(bytes, {
      headers: {
        "Content-Type": info.mime,
        "Cache-Control": "private, max-age=300",
        "X-Content-Type-Options": "nosniff",
      },
    });
  });
}
