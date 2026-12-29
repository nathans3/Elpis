import type { PublicationLookupResult } from "./enrich";

/**
 * Progress of the background publication pipeline. Stored as JSON in
 * criterion_inputs under PIPELINE_STATUS_KEY so it survives reloads and the
 * workspace can poll it.
 */

export const PIPELINE_STATUS_KEY = "pipeline";

export type StepState = "idle" | "processing" | "done" | "needs_review" | "failed" | "skipped";

export type PipelineStepKey = "journals" | "pubmed" | "metrics" | "rankings" | "drafts";

export interface PipelineStep {
  state: StepState;
  message?: string;
}

export interface PipelineStatus {
  runId: string;
  state: "processing" | "done" | "needs_review" | "failed";
  startedAt: string;
  finishedAt?: string;
  steps: Record<PipelineStepKey, PipelineStep>;
  publications: PublicationLookupResult[];
  /** Ranking rows still waiting on the user. */
  rankingsNeedingInput?: number;
  /**
   * While processing: the run holds the petition until this time (renewed at
   * every step). A "processing" status past it was cut off (a crash or a
   * server time limit) and no longer blocks a new run.
   */
  leaseUntil?: string;
  /** Another run was asked for while this one ran (any server instance). */
  rerunRequested?: boolean;
}

/** How long a run may go without progress before it counts as stopped. */
export const PIPELINE_LEASE_MS = 5 * 60 * 1000;

/** Whether a stored status belongs to a run that is still going. */
export function isLiveRun(status: PipelineStatus | null, now = Date.now()): boolean {
  if (!status || status.state !== "processing") return false;

  const until = Date.parse(status.leaseUntil ?? "") || Date.parse(status.startedAt) + PIPELINE_LEASE_MS;

  return until > now;
}

/**
 * A status as the workspace should see it: a run that stopped without
 * finishing reads as failed, so the Re-run button is available again.
 */
export function settledStatus(status: PipelineStatus | null, now = Date.now()): PipelineStatus | null {
  if (!status || status.state !== "processing" || isLiveRun(status, now)) return status;

  const steps = Object.fromEntries(
    Object.entries(status.steps).map(([key, step]) => [
      key,
      step.state === "processing" || step.state === "idle"
        ? { state: "failed" as const, message: "The run stopped before finishing (it timed out or the server restarted). Run it again." }
        : step,
    ]),
  ) as PipelineStatus["steps"];

  return { ...status, state: "failed", steps };
}

export function emptyStatus(runId: string): PipelineStatus {
  return {
    runId,
    state: "processing",
    startedAt: new Date().toISOString(),
    steps: {
      journals: { state: "idle" },
      pubmed: { state: "idle" },
      metrics: { state: "idle" },
      rankings: { state: "idle" },
      drafts: { state: "idle" },
    },
    publications: [],
  };
}

export function readStatus(
  inputs: Record<string, Record<string, string>> | Record<string, string> | undefined,
): PipelineStatus | null {
  const raw =
    inputs && typeof (inputs as Record<string, unknown>).status === "string"
      ? (inputs as Record<string, string>).status
      : undefined;

  if (!raw) {
    return null;
  }

  try {
    return JSON.parse(raw) as PipelineStatus;
  } catch {
    return null;
  }
}

/** Overall state once every step has finished. */
export function overallState(steps: Record<PipelineStepKey, PipelineStep>): PipelineStatus["state"] {
  const states = Object.values(steps).map((step) => step.state);

  if (states.includes("failed")) {
    return "failed";
  }

  if (states.includes("needs_review")) {
    return "needs_review";
  }

  return "done";
}

export const PUBLICATION_STATUS_TEXT: Record<PublicationLookupResult["status"], string> = {
  matched: "Matched on PubMed",
  no_pmid: "No PMID — enter co-authors and funding by hand",
  invalid_pmid: "PMID is not a valid PubMed ID",
  not_found: "PMID not found on PubMed",
  mismatch: "PMID does not match this title/year — please check",
  fetch_failed: "PubMed could not be reached; previous data kept",
};
