import { requirePetitionOwner } from "@/lib/auth";
import { guard, ok, unauthorized } from "@/lib/api/respond";
import { readJobs } from "@/lib/research/jobs";
import { researchEnabled } from "@/lib/research/agent";

/** Progress of every research job (journals, boards, news, decisions). */
export async function GET(_request: Request, { params }: { params: { id: string } }) {
  return guard(async () => {
    const auth = await requirePetitionOwner(params.id);

    if (!auth) {
      return unauthorized();
    }

    return ok({ claude: researchEnabled(), jobs: await readJobs(auth.db, params.id) });
  });
}

export const dynamic = "force-dynamic";
