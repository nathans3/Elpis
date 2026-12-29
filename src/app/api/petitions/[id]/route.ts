import { requirePetitionOwner } from "@/lib/auth";
import { deletePetition } from "@/lib/db/repository";
import { serverEnv } from "@/lib/env";
import { guard, ok, unauthorized } from "@/lib/api/respond";

/** Permanently delete one of the owner's petitions (confirmed in the UI first). */
export async function DELETE(_request: Request, { params }: { params: { id: string } }) {
  return guard(async () => {
    const auth = await requirePetitionOwner(params.id);

    if (!auth) {
      return unauthorized();
    }

    await deletePetition(auth.db, params.id, serverEnv.evidenceBucket);

    return ok({ deleted: params.id });
  });
}
