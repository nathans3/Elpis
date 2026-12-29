import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { getInputs, listRows, setInputs } from "@/lib/db/repository";
import { jobHasInputs, jobSignature } from "./job-signature";
import { OpenAlexBudgetError } from "./openalex";
import { researchEnabled } from "./agent";

/**
 * Long research jobs (journal About pages, editorial-board pages, news
 * coverage, prior USCIS decisions) run in batches: each request works until
 * close to the server time limit, saves which items are finished, and the
 * browser asks again until the job is done. A lease in the database keeps two
 * runs of the same job from overlapping and expires if a run is cut off.
 */

import { AGENT_JOB_LABEL, AGENT_JOBS, AGENTS_KEY, type AgentJob, type JobStatus } from "./job-types";

export { AGENT_JOB_LABEL, AGENT_JOBS, AGENTS_KEY, type AgentJob, type JobStatus };

const LEASE_MS = 5 * 60 * 1000;
/** Stop starting new items after this long (route limit is 300 s). */
const BATCH_MS = 220 * 1000;

export function readJob(raw: string | undefined): JobStatus | null {
  try {
    return raw ? (JSON.parse(raw) as JobStatus) : null;
  } catch {
    return null;
  }
}

export async function readJobs(db: SupabaseClient, petitionId: string): Promise<Record<AgentJob, JobStatus | null>> {
  const stored = (await getInputs(db, petitionId))[AGENTS_KEY] ?? {};

  return Object.fromEntries(AGENT_JOBS.map((job) => [job, readJob(stored[job])])) as Record<AgentJob, JobStatus | null>;
}

async function saveJob(db: SupabaseClient, petitionId: string, job: AgentJob, status: JobStatus) {
  const stored = (await getInputs(db, petitionId))[AGENTS_KEY] ?? {};
  await setInputs(db, petitionId, AGENTS_KEY, { ...stored, [job]: JSON.stringify(status) });
}

export interface JobContext {
  db: SupabaseClient;
  petitionId: string;
  userId: string;
  /** True once this batch should stop starting new items. */
  outOfTime(): boolean;
  isFinished(key: string): boolean;
  /** Mark an item finished, with a plain sentence about the result (`needsUser`: the user has something to do). */
  finish(key: string, line?: string, needsUser?: boolean): Promise<void>;
  setTotal(total: number): void;
  progress(message: string): Promise<void>;
}

export type JobRunner = (ctx: JobContext) => Promise<void>;

/**
 * Run one batch of a job. `fresh` starts over (forgets finished items).
 * Returns the status; `state: "running"` means call again for the next batch.
 */
export async function runJobBatch(
  db: SupabaseClient,
  petitionId: string,
  userId: string,
  job: AgentJob,
  runner: JobRunner,
  options: { fresh?: boolean; worksWithoutClaude?: boolean } = {},
): Promise<JobStatus> {
  const now = Date.now();
  const previous = (await readJobs(db, petitionId))[job];

  // Nothing to work on (e.g. no board memberships): done, and it says so.
  const [allRows, allInputs] = await Promise.all([listRows(db, petitionId), getInputs(db, petitionId)]).catch(() => [null, null] as const);

  if (allRows && allInputs && !jobHasInputs(job, allRows, allInputs)) {
    const status: JobStatus = {
      state: "done",
      finished: [],
      done: 0,
      total: 0,
      message: "Nothing to research yet.",
      log: [],
      needs: [],
      startedAt: new Date(now).toISOString(),
      finishedAt: new Date(now).toISOString(),
      signature: jobSignature(job, allRows, allInputs),
    };
    await saveJob(db, petitionId, job, status);

    return status;
  }

  // Some jobs do useful work from open databases alone (e.g. citation counts).
  if (!researchEnabled() && !options.worksWithoutClaude) {
    const status: JobStatus = {
      state: "needs_claude",
      finished: previous?.finished ?? [],
      done: previous?.done ?? 0,
      total: previous?.total ?? 0,
      message: "Elpis needs Claude for this: add ANTHROPIC_API_KEY to the server, then run it again.",
      log: previous?.log ?? [],
      startedAt: new Date(now).toISOString(),
      signature: await currentSignature(db, petitionId, job),
    };
    await saveJob(db, petitionId, job, status);

    return status;
  }

  // Another batch holds the job: report it rather than overlap.
  if (previous?.state === "running" && previous.leaseUntil && Date.parse(previous.leaseUntil) > now) {
    return previous;
  }

  const fresh = options.fresh || !previous || previous.state === "done" || previous.state === "failed" || previous.state === "needs_claude";
  const status: JobStatus = {
    state: "running",
    finished: fresh ? [] : previous!.finished,
    done: fresh ? 0 : previous!.done,
    total: fresh ? 0 : previous!.total,
    message: AGENT_JOB_LABEL[job],
    log: fresh ? [] : previous!.log,
    needs: fresh ? [] : previous!.needs ?? [],
    startedAt: fresh ? new Date(now).toISOString() : previous!.startedAt,
    leaseUntil: new Date(now + LEASE_MS).toISOString(),
    signature: fresh ? await currentSignature(db, petitionId, job) : previous!.signature,
  };
  await saveJob(db, petitionId, job, status);

  let ranOut = false;
  const ctx: JobContext = {
    db,
    petitionId,
    userId,
    outOfTime: () => {
      ranOut = ranOut || Date.now() - now > BATCH_MS;

      return ranOut;
    },
    isFinished: (key) => status.finished.includes(key),
    finish: async (key, line, needsUser) => {
      if (!status.finished.includes(key)) {
        status.finished.push(key);
        status.done = status.finished.length;
      }

      if (line) status.log = [...status.log, line].slice(-60);
      if (line && needsUser) status.needs = [...(status.needs ?? []), line].slice(-30);

      status.leaseUntil = new Date(Date.now() + LEASE_MS).toISOString();
      await saveJob(db, petitionId, job, status);
    },
    setTotal: (total) => {
      status.total = total;
    },
    progress: async (message) => {
      status.message = message;
      status.leaseUntil = new Date(Date.now() + LEASE_MS).toISOString();
      await saveJob(db, petitionId, job, status);
    },
  };

  try {
    await runner(ctx);
    // Items can be added while running (e.g. a merged duplicate): never "15 of 14".
    status.total = Math.max(status.total, status.done);
    status.state = ranOut ? "running" : "done";
    status.message = ranOut ? `${AGENT_JOB_LABEL[job]} (${status.done} of ${status.total})…` : status.total === 0 ? "Nothing to research yet." : `Finished: ${status.done} of ${status.total}.`;
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    console.error(`[agents:${job}]`, reason);
    status.state = "failed";
    status.message = `Stopped: ${reason}${/[.!]$/.test(reason) ? "" : "."} What was found so far is kept; run it again to continue.`;

    // Something the user can act on (e.g. an OpenAlex key) goes to their to-do list.
    if (error instanceof OpenAlexBudgetError) status.needs = [...new Set([...(status.needs ?? []), reason])];
  }

  status.leaseUntil = undefined;
  status.finishedAt = status.state === "running" ? undefined : new Date().toISOString();
  await saveJob(db, petitionId, job, status);

  return status;
}

/** The fingerprint of the data a job reads, taken when a run starts. */
async function currentSignature(db: SupabaseClient, petitionId: string, job: AgentJob): Promise<string | undefined> {
  try {
    const [rows, inputs] = await Promise.all([listRows(db, petitionId), getInputs(db, petitionId)]);

    return jobSignature(job, rows, inputs);
  } catch {
    return undefined;
  }
}
