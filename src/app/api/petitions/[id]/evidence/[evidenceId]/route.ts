import { requirePetitionOwner } from "@/lib/auth";
import {
  linkEvidenceCriteria,
  renameEvidence,
  softDeleteEvidence,
  writeAudit,
} from "@/lib/db/repository";
import { badRequest, guard, ok, unauthorized } from "@/lib/api/respond";
import { z } from "zod";

const patchSchema = z.object({
  title: z.string().min(1).max(300).optional(),
  criterionKeys: z.array(z.string().min(1)).max(40).optional(),
});

export async function PATCH(
  request: Request,
  { params }: { params: { id: string; evidenceId: string } },
) {
  return guard(async () => {
    const auth = await requirePetitionOwner(params.id);

    if (!auth) {
      return unauthorized();
    }

    const body = await request.json().catch(() => null);
    const parsed = patchSchema.safeParse(body);

    if (!parsed.success || (!parsed.data.title && !parsed.data.criterionKeys)) {
      return badRequest("invalid_update");
    }

    if (parsed.data.title) {
      await renameEvidence(auth.db, params.evidenceId, parsed.data.title);
    }

    if (parsed.data.criterionKeys) {
      await linkEvidenceCriteria(
        auth.db,
        params.evidenceId,
        parsed.data.criterionKeys,
      );
    }

    await writeAudit(auth.db, {
      petitionId: params.id,
      actorId: auth.userId,
      action: "evidence.update",
      detail: { evidenceId: params.evidenceId },
    });

    return ok({ id: params.evidenceId });
  });
}

export async function DELETE(
  _request: Request,
  { params }: { params: { id: string; evidenceId: string } },
) {
  return guard(async () => {
    const auth = await requirePetitionOwner(params.id);

    if (!auth) {
      return unauthorized();
    }

    await softDeleteEvidence(auth.db, params.evidenceId);
    await writeAudit(auth.db, {
      petitionId: params.id,
      actorId: auth.userId,
      action: "evidence.delete",
      detail: { evidenceId: params.evidenceId },
    });

    return ok({ id: params.evidenceId });
  });
}
