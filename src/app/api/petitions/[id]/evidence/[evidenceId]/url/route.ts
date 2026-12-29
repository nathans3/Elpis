import { requirePetitionOwner } from "@/lib/auth";
import { listEvidence } from "@/lib/db/repository";
import { serverEnv } from "@/lib/env";
import { fail, guard, notFound, ok, unauthorized } from "@/lib/api/respond";

/**
 * Issue a short-lived signed URL for previewing a private evidence PDF. The URL
 * is never public; it expires quickly and is only issued to the petition owner.
 */
export async function GET(
  _request: Request,
  { params }: { params: { id: string; evidenceId: string } },
) {
  return guard(async () => {
    const auth = await requirePetitionOwner(params.id);

    if (!auth) {
      return unauthorized();
    }

    const evidence = await listEvidence(auth.db, params.id);
    const item = evidence.find((entry) => entry.id === params.evidenceId);

    if (!item) {
      return notFound();
    }

    if (!item.storagePath) {
      return fail("no_file", 404, "researched_source_has_no_pdf");
    }

    const { data, error } = await auth.db.storage
      .from(serverEnv.evidenceBucket)
      .createSignedUrl(item.storagePath, 120);

    if (error || !data) {
      return fail("sign_failed", 502);
    }

    return ok({ url: data.signedUrl, expiresIn: 120 });
  });
}
