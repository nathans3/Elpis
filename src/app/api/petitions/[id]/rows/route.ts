import { requirePetitionOwner } from "@/lib/auth";
import { listRows } from "@/lib/db/repository";
import { upsertRowSchema } from "@/lib/validation/schemas";
import { RowSaveError, saveRow } from "@/lib/records/save-row";
import { badRequest, fail, guard, ok, unauthorized } from "@/lib/api/respond";

export async function GET(
  request: Request,
  { params }: { params: { id: string } },
) {
  return guard(async () => {
    const auth = await requirePetitionOwner(params.id);

    if (!auth) {
      return unauthorized();
    }

    const url = new URL(request.url);
    const criterionKey = url.searchParams.get("criterionKey") ?? undefined;
    const rows = await listRows(auth.db, params.id, criterionKey);

    return ok(rows);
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
    const parsed = upsertRowSchema.safeParse(body);

    if (!parsed.success) {
      return badRequest("invalid_row");
    }

    try {
      return ok(await saveRow(auth.db, params.id, auth.userId, parsed.data));
    } catch (error) {
      if (error instanceof RowSaveError) {
        return fail(error.code, 422, error.message === error.code ? undefined : error.message);
      }

      throw error;
    }
  });
}
