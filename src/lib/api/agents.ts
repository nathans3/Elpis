"use client";

import { api } from "./client";
import { WORKS_WITHOUT_CLAUDE, type AgentJob, type JobStatus } from "@/lib/research/job-types";
import { jobSignature } from "@/lib/research/job-signature";
import type { EvidenceRow } from "@/lib/types";

/**
 * Run a research job to the end without a component (e.g. right after setup
 * or after a decision is uploaded): keeps asking for the next batch while the
 * job is still running. Errors are logged, never thrown.
 */
export async function runJobToEnd(petitionId: string, job: AgentJob, fresh = false): Promise<JobStatus | null> {
  let last: JobStatus | null = null;

  try {
    for (let batch = 0; batch < 40; batch += 1) {
      last = await api.runAgentJob(petitionId, job, fresh && batch === 0);

      if (last.state !== "running") break;

      if (last.leaseUntil) await new Promise((resolve) => setTimeout(resolve, 4000));
    }
  } catch (error) {
    console.warn(`[agents] ${job} stopped:`, error);
  }

  return last;
}

/** One automatic worker per petition, so two sections never run jobs at once. */
const workers = new Map<string, Promise<void>>();
const tried = new Map<string, string>();

/**
 * Keep results current without the user waiting or pressing Run: start every
 * job that has never run, or whose input fingerprint changed since its last
 * run (e.g. a PMID was added). Unchanged results are left alone. Each job is
 * tried at most once per fingerprint in a browser session.
 */
export function autoRunJobs(
  petitionId: string,
  jobs: AgentJob[],
  data: { rows: EvidenceRow[]; inputs: Record<string, Record<string, string> | undefined> },
  onUpdated: () => void,
): void {
  autoRunSignatures(petitionId, Object.fromEntries(jobs.map((job) => [job, jobSignature(job, data.rows, data.inputs)])), onUpdated);
}

/**
 * The same, from fingerprints worked out on the server (the petition overview
 * runs every job the user's uploads make possible, without sending its rows).
 */
export function autoRunSignatures(petitionId: string, signatures: Partial<Record<AgentJob, string>>, onUpdated: () => void): void {
  const jobs = Object.keys(signatures) as AgentJob[];
  const run = async () => {
    const answer = await api.agentJobs(petitionId).catch(() => null);
    const statuses: Partial<Record<AgentJob, JobStatus | null>> = answer?.jobs ?? {};
    let changed = false;

    for (const job of jobs) {
      const signature = signatures[job]!;
      const status = statuses[job];
      const key = `${petitionId}:${job}`;

      const live = status?.state === "running" && Boolean(status.leaseUntil) && Date.parse(status.leaseUntil!) > Date.now();

      if (live) continue;

      // Stopped mid-way (the page was closed): pick up where it left off.
      if (status?.state === "running" && status.signature === signature) {
        await runJobToEnd(petitionId, job);
        changed = true;
        onUpdated();
        continue;
      }

      if (tried.get(key) === signature) continue;
      // Unchanged data and a finished run: keep the results (a failed run is
      // retried once; a step that waited for Claude runs once Claude is there).
      if (status && status.signature === signature && status.state !== "failed" && !(status.state === "needs_claude" && (answer?.claude || WORKS_WITHOUT_CLAUDE.has(job)))) continue;

      tried.set(key, signature);
      await runJobToEnd(petitionId, job, true);
      changed = true;
      // Show each part as soon as its step is done, not only at the end.
      onUpdated();
    }

    if (changed) onUpdated();
  };
  const previous = workers.get(petitionId) ?? Promise.resolve();
  const next = previous.then(run, run);

  workers.set(petitionId, next.catch(() => undefined));
}
