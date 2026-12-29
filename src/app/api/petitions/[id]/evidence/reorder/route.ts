import { requirePetitionOwner } from "@/lib/auth";
import { applyOrder, listEvidence, writeAudit } from "@/lib/db/repository";
import { reorderEvidence } from "@/lib/exhibits/engine";
import { reorderEvidenceSchema } from "@/lib/validation/schemas";
import { badRequest, guard, ok, unauthorized } from "@/lib/api/respond";

export async function POST(
  request: Request,
  { params }: { params: { id: string } },
) {
  return guard(async () => {
    const auth = await requirePetitionOwner(params.id);

    if (!auth) {
      return unauthorized();
    }

    const body = await request.json().catch(() => null);
    const parsed = reorderEvidenceSchema.safeParse(body);

    if (!parsed.success) {
      return badRequest("invalid_reorder");
    }

    const evidence = await listEvidence(auth.db, params.id);
    const updates = reorderEvidence(
      evidence,
      parsed.data.evidenceItemId,
      parsed.data.toIndex,
    );

    await applyOrder(auth.db, updates);
    await writeAudit(auth.db, {
      petitionId: params.id,
      actorId: auth.userId,
      action: "evidence.reorder",
      detail: { evidenceId: parsed.data.evidenceItemId },
    });

    const refreshed = await listEvidence(auth.db, params.id);

    return ok(refreshed.filter((item) => item.deletedAt === null));
  });
}
