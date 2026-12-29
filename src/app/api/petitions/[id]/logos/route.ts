import { requirePetitionOwner } from "@/lib/auth";
import { getInputs, listRows, writeAudit } from "@/lib/db/repository";
import { fillLogos } from "@/lib/figures/fill-logos";
import { logoSlots } from "@/lib/figures/logos";
import { guard, ok, unauthorized } from "@/lib/api/respond";

/** The logos the letter shows (from the record), with what is filled in. */
export async function GET(_request: Request, { params }: { params: { id: string } }) {
  return guard(async () => {
    const auth = await requirePetitionOwner(params.id);

    if (!auth) {
      return unauthorized();
    }

    const [rows, inputs] = await Promise.all([listRows(auth.db, params.id), getInputs(auth.db, params.id)]);

    return ok(logoSlots(rows, inputs));
  });
}

/**
 * Fill in every empty logo from Wikipedia (exact-name matches only). Logos the
 * user uploaded are never replaced. Returns what happened for each slot.
 */
export async function POST(_request: Request, { params }: { params: { id: string } }) {
  return guard(async () => {
    const auth = await requirePetitionOwner(params.id);

    if (!auth) {
      return unauthorized();
    }

    const results = await fillLogos(auth.db, params.id);

    await writeAudit(auth.db, {
      petitionId: params.id,
      actorId: auth.userId,
      action: "logos.fill",
      detail: { filled: results.filter((r) => r.status === "filled").length },
    });

    return ok(results);
  });
}
