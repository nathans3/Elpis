"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { api, ApiError } from "@/lib/api/client";
import type { AgentJob, JobStatus } from "@/lib/research/job-types";

/**
 * Run a research job to the end: each call does one batch on the server, and
 * this keeps calling while the job says it is still running. Progress is
 * readable while it works.
 */
export function useAgentJob(petitionId: string, job: AgentJob, onDone?: () => void) {
  const [status, setStatus] = useState<JobStatus | null>(null);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const live = useRef(true);
  const doneRef = useRef(onDone);
  doneRef.current = onDone;

  useEffect(() => {
    live.current = true;
    void api
      .agentJobs(petitionId)
      .then((result) => {
        if (live.current) setStatus(result.jobs[job]);
      })
      .catch(() => undefined);

    return () => {
      live.current = false;
    };
  }, [petitionId, job]);

  const run = useCallback(
    async (fresh = false): Promise<JobStatus | null> => {
      setRunning(true);
      setError(null);
      let last: JobStatus | null = null;

      try {
        for (let batch = 0; batch < 40; batch += 1) {
          last = await api.runAgentJob(petitionId, job, fresh && batch === 0);

          if (live.current) setStatus(last);

          if (last.state !== "running") break;

          // Another batch holds the job: wait a little before asking again.
          if (last.leaseUntil) await new Promise((resolve) => setTimeout(resolve, 4000));
        }
      } catch (err) {
        setError(err instanceof ApiError ? `${err.code}${err.message && err.message !== err.code ? `: ${err.message}` : ""}` : "The job could not run.");
      } finally {
        if (live.current) setRunning(false);
        doneRef.current?.();
      }

      return last;
    },
    [petitionId, job],
  );

  return { status, running, error, run };
}
