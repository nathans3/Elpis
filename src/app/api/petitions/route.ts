import { getAuth } from "@/lib/auth";
import { createPetition, listPetitions, writeAudit } from "@/lib/db/repository";
import { createPetitionSchema } from "@/lib/validation/schemas";
import { badRequest, guard, ok, unauthorized } from "@/lib/api/respond";

export async function GET() {
  return guard(async () => {
    const auth = await getAuth();

    if (!auth) {
      return unauthorized();
    }

    const petitions = await listPetitions(auth.db);

    return ok(petitions);
  });
}

export async function POST(request: Request) {
  return guard(async () => {
    const auth = await getAuth();

    if (!auth) {
      return unauthorized();
    }

    const body = await request.json().catch(() => null);
    const parsed = createPetitionSchema.safeParse(body);

    if (!parsed.success) {
      return badRequest("invalid_petition");
    }

    const petition = await createPetition(
      auth.db,
      auth.userId,
      parsed.data.title,
      parsed.data.locale,
    );

    await writeAudit(auth.db, {
      petitionId: petition.id,
      actorId: auth.userId,
      action: "petition.create",
      detail: { title: petition.title },
    });

    return ok(petition, { status: 201 });
  });
}
