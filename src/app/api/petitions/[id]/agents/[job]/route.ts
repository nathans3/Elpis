import { requirePetitionOwner } from "@/lib/auth";
import { badRequest, guard, ok, unauthorized } from "@/lib/api/respond";
import { AGENT_JOBS, runJobBatch, type AgentJob, type JobRunner } from "@/lib/research/jobs";
import { WORKS_WITHOUT_CLAUDE } from "@/lib/research/job-types";
import { runDecisionsJob } from "@/lib/research/decisions-agent";
import { runJournalsJob } from "@/lib/research/journals-agent";
import { runBoardsJob } from "@/lib/research/boards-agent";
import { runNewsJob } from "@/lib/research/news-agent";
import { runCitationsJob } from "@/lib/research/citations-agent";
import { runConferencesJob } from "@/lib/research/conferences-agent";
import { runReviewersJob } from "@/lib/research/reviewers-agent";
import { runDimensionsJob } from "@/lib/research/dimensions-agent";
import { runNobelJob } from "@/lib/research/nobel-agent";
import { runInstitutionsJob } from "@/lib/research/institutions-agent";
import { runReferencesJob } from "@/lib/research/references-agent";
import { runRatesJob } from "@/lib/research/rates-agent";
import { runScholarJob } from "@/lib/research/scholar-agent";
import { runPeersJob } from "@/lib/research/peers-agent";
import { runLettersJob } from "@/lib/research/letters-agent";

const RUNNERS: Record<AgentJob, JobRunner> = {
  decisions: runDecisionsJob,
  journals: runJournalsJob,
  boards: runBoardsJob,
  news: runNewsJob,
  citations: runCitationsJob,
  conferences: runConferencesJob,
  reviewers: runReviewersJob,
  dimensions: runDimensionsJob,
  nobel: runNobelJob,
  institutions: runInstitutionsJob,
  references: runReferencesJob,
  rates: runRatesJob,
  scholar: runScholarJob,
  peers: runPeersJob,
  letters: runLettersJob,
};


/**
 * Run one batch of a research job. The answer's state is "running" while
 * there is more to do: the browser calls again until it is "done".
 * Body: { fresh?: boolean } to start over.
 */
export async function POST(request: Request, { params }: { params: { id: string; job: string } }) {
  return guard(async () => {
    const auth = await requirePetitionOwner(params.id);

    if (!auth) {
      return unauthorized();
    }

    if (!(AGENT_JOBS as readonly string[]).includes(params.job)) {
      return badRequest("unknown_job");
    }

    const body = (await request.json().catch(() => ({}))) as { fresh?: boolean };
    const job = params.job as AgentJob;

    return ok(await runJobBatch(auth.db, params.id, auth.userId, job, RUNNERS[job], { fresh: Boolean(body?.fresh), worksWithoutClaude: WORKS_WITHOUT_CLAUDE.has(job) }));
  });
}

// Careful research can take minutes; each batch stays under this limit.
export const maxDuration = 300;
export const dynamic = "force-dynamic";
