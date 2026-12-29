import { z } from "zod";
import { requirePetitionOwner } from "@/lib/auth";
import { attachFullText } from "@/lib/pipeline/fulltext";
import { badRequest, guard, ok, unauthorized } from "@/lib/api/respond";

const bodySchema = z.object({
  rowIds: z.array(z.string().max(80)).max(300).optional(),
  retry: z.boolean().optional(),
});

/** Attach open-access PDFs to the petition's publications (from their PMIDs). */
export async function POST(request: Request, { params }: { params: { id: string } }) {
  return guard(async () => {
    const auth = await requirePetitionOwner(params.id);

    if (!auth) {
      return unauthorized();
    }

    const parsed = bodySchema.safeParse(await request.json().catch(() => ({})));

    if (!parsed.success) {
      return badRequest("invalid_body");
    }

    return ok(await attachFullText(auth.db, params.id, parsed.data));
  });
}
