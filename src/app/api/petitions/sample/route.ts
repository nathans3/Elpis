import { getAuth } from "@/lib/auth";
import { writeAudit } from "@/lib/db/repository";
import { loadSamplePetition } from "@/lib/demo/load-sample";
import { guard, ok, unauthorized } from "@/lib/api/respond";

/**
 * Create a petition from the fictional full-size sample, to show what a
 * complete letter looks like. Every name and number in it is invented.
 */
export async function POST() {
  return guard(async () => {
    const auth = await getAuth();

    if (!auth) {
      return unauthorized();
    }

    const id = await loadSamplePetition(auth.db, auth.userId);
    await writeAudit(auth.db, { petitionId: id, actorId: auth.userId, action: "petition.sample", detail: {} });

    return ok({ id });
  });
}
