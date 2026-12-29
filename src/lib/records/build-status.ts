import "server-only";
import type { BuildStatus } from "@/lib/records/grow";
import { readJob } from "@/lib/research/jobs";
import { AGENT_JOBS, AGENTS_KEY } from "@/lib/research/job-types";
import { researchEnabled } from "@/lib/research/agent";
import { isPipelineRunning } from "@/lib/pipeline/run";
import { PIPELINE_STATUS_KEY, readStatus } from "@/lib/pipeline/status";

/** What the automatic steps are doing for a petition (for "why is this part not in the letter"). */
export function buildStatus(petitionId: string, inputs: Record<string, Record<string, string>>): BuildStatus {
  return {
    jobs: Object.fromEntries(AGENT_JOBS.map((job) => [job, readJob((inputs[AGENTS_KEY] ?? {})[job])])),
    pipelineRunning: isPipelineRunning(petitionId, readStatus(inputs[PIPELINE_STATUS_KEY])),
    claude: researchEnabled(),
  };
}
