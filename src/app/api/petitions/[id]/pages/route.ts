import { requirePetitionOwner } from "@/lib/auth";
import { badRequest, guard, ok, unauthorized } from "@/lib/api/respond";
import { dismissPageRequest, listPageRequests, resolvePageRequest } from "@/lib/research/page-requests";

/**
 * Pages for the user to save. GET lists them; POST { id, evidenceItemId }
 * files what the saved PDF proves; DELETE { id } dismisses one.
 */
export async function GET(_request: Request, { params }: { params: { id: string } }) {
  return guard(async () => {
    const auth = await requirePetitionOwner(params.id);

    if (!auth) return unauthorized();

    return ok(await listPageRequests(auth.db, params.id));
  });
}

export async function POST(request: Request, { params }: { params: { id: string } }) {
  return guard(async () => {
    const auth = await requirePetitionOwner(params.id);

    if (!auth) return unauthorized();

    const body = (await request.json().catch(() => ({}))) as { id?: string; evidenceItemId?: string };

    if (!body.id || !body.evidenceItemId) return badRequest("id_and_evidence_required");

    return ok(await resolvePageRequest(auth.db, params.id, auth.userId, body.id, body.evidenceItemId));
  });
}

export async function DELETE(request: Request, { params }: { params: { id: string } }) {
  return guard(async () => {
    const auth = await requirePetitionOwner(params.id);

    if (!auth) return unauthorized();

    const body = (await request.json().catch(() => ({}))) as { id?: string };

    if (!body.id) return badRequest("id_required");

    await dismissPageRequest(auth.db, params.id, body.id);

    return ok({ id: body.id });
  });
}

export const maxDuration = 300;
export const dynamic = "force-dynamic";
