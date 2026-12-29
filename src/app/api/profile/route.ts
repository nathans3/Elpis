import { getAuth } from "@/lib/auth";
import { getProfile, upsertProfile, writeAudit } from "@/lib/db/repository";
import { badRequest, guard, ok, unauthorized } from "@/lib/api/respond";
import { z } from "zod";

const profileSchema = z.object({
  fullName: z.string().max(200).optional(),
  field: z.string().max(200).optional(),
  locale: z.literal("en").optional(),
});

export async function GET() {
  return guard(async () => {
    const auth = await getAuth();

    if (!auth) {
      return unauthorized();
    }

    const profile = await getProfile(auth.db, auth.userId);

    return ok(profile ?? { fullName: "", field: "", locale: "en" });
  });
}

export async function POST(request: Request) {
  return guard(async () => {
    const auth = await getAuth();

    if (!auth) {
      return unauthorized();
    }

    const body = await request.json().catch(() => null);
    const parsed = profileSchema.safeParse(body);

    if (!parsed.success) {
      return badRequest("invalid_profile");
    }

    await upsertProfile(auth.db, auth.userId, parsed.data);
    await writeAudit(auth.db, {
      petitionId: null,
      actorId: auth.userId,
      action: "profile.update",
    });

    return ok({ updated: true });
  });
}
