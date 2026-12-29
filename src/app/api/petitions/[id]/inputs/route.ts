import { requirePetitionOwner } from "@/lib/auth";
import { getInputs, listEvidence, setInputs, writeAudit } from "@/lib/db/repository";
import { badRequest, fail, guard, ok, unauthorized } from "@/lib/api/respond";
import { syncRecordMirrors } from "@/lib/records/mirrors";
import { getCriterion } from "@/lib/criteria/registry";
import { validateFieldValue } from "@/lib/validation/schemas";
import { z } from "zod";

const setInputsSchema = z.object({
  criterionKey: z.string().min(1),
  values: z.record(z.string().max(8000)),
});

export async function GET(
  _request: Request,
  { params }: { params: { id: string } },
) {
  return guard(async () => {
    const auth = await requirePetitionOwner(params.id);

    if (!auth) {
      return unauthorized();
    }

    const inputs = await getInputs(auth.db, params.id);

    return ok(inputs);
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

    const body = await request.json().catch(() => null);
    const parsed = setInputsSchema.safeParse(body);

    if (!parsed.success) {
      return badRequest("invalid_inputs");
    }

    // Type-check declared inputs; evidence slots must belong to this petition.
    const criterion = getCriterion(parsed.data.criterionKey);
    const errors: string[] = [];
    const evidenceIds: string[] = [];

    for (const field of criterion?.inputs ?? []) {
      const raw = parsed.data.values[field.id]?.trim() ?? "";
      const error = validateFieldValue(field, raw);

      if (error) {
        errors.push(`${error}:${field.id}`);
      }

      if (field.type === "evidence" && raw) {
        evidenceIds.push(raw);
      }
    }

    if (errors.length > 0) {
      return fail("inputs_invalid", 422, errors.join(","));
    }

    if (evidenceIds.length > 0) {
      const owned = new Set(
        (await listEvidence(auth.db, params.id))
          .filter((item) => item.deletedAt === null)
          .map((item) => item.id),
      );

      if (evidenceIds.some((id) => !owned.has(id))) {
        return fail("evidence_not_found", 422);
      }
    }

    await setInputs(
      auth.db,
      params.id,
      parsed.data.criterionKey,
      parsed.data.values,
    );

    // The profile form does not hold the letter/decision summaries; restore them.
    if (parsed.data.criterionKey === "records") {
      await syncRecordMirrors(auth.db, params.id);
    }

    await writeAudit(auth.db, {
      petitionId: params.id,
      actorId: auth.userId,
      action: "inputs.save",
      detail: { criterionKey: parsed.data.criterionKey },
    });

    return ok({ criterionKey: parsed.data.criterionKey });
  });
}
