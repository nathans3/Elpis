import { requirePetitionOwner } from "@/lib/auth";
import { getInputs } from "@/lib/db/repository";
import { guard, ok, unauthorized } from "@/lib/api/respond";
import { isPipelineRunning, startPublicationPipeline } from "@/lib/pipeline/run";
import { PIPELINE_STATUS_KEY, readStatus, settledStatus } from "@/lib/pipeline/status";

/** Current publication-pipeline status (polled by the workspace). */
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
    const stored = readStatus(inputs[PIPELINE_STATUS_KEY]);

    return ok({
      running: isPipelineRunning(params.id, stored),
      // A run cut off part-way reads as failed, so it never blocks Re-run.
      status: settledStatus(stored),
    });
  });
}

/**
 * Run the publication pipeline (unique journals, PubMed enrichment, Scimago
 * rankings, re-drafts) and answer when it has finished. The status bar fires
 * it without waiting and polls GET; the Run buttons wait for it.
 */
export async function POST(
  _request: Request,
  { params }: { params: { id: string } },
) {
  return guard(async () => {
    const auth = await requirePetitionOwner(params.id);

    if (!auth) {
      return unauthorized();
    }

    const status = await startPublicationPipeline(auth.db, {
      petitionId: params.id,
      userId: auth.userId,
    });

    return ok({ running: isPipelineRunning(params.id, status), status: settledStatus(status) });
  });
}

// PubMed + Scimago + re-drafting can take a while for long CVs.
export const maxDuration = 300;
export const dynamic = "force-dynamic";
