"use client";

import { useEffect, useState } from "react";
import { useI18n } from "@/lib/i18n/context";
import { api } from "@/lib/api/client";
import { AGENT_JOB_LABEL, type AgentJob, type JobStatus } from "@/lib/research/job-types";
import type { RequirementStatus } from "@/lib/criteria/completion";
import type { DraftWarning } from "@/lib/types";
import type { PipelineReport } from "./PipelineStatusBar";

/**
 * One status card per section, replacing the separate agent, requirement and
 * "things to check" banners: a single line saying where the section stands,
 * a plain list of what the user has to do, a collapsible account of what
 * Elpis did, and the Run button.
 */
export function SectionStatus({
  petitionId,
  requirements,
  warnings,
  tips,
  pipeline,
  jobs,
  running,
  runPhase,
  runSummary,
  runError,
  runLabel,
  onRun,
  refreshKey,
}: {
  petitionId: string;
  requirements: RequirementStatus[];
  warnings: DraftWarning[];
  /** Advice for this criterion (i18n keys). */
  tips: string[];
  pipeline: PipelineReport | null;
  /** Research jobs that feed this section. */
  jobs: AgentJob[];
  running: boolean;
  runPhase: string | null;
  runSummary: string | null;
  runError: string | null;
  runLabel: string;
  onRun: () => void;
  /** Changes when the section reloads (re-reads job progress). */
  refreshKey?: number;
}) {
  const { t } = useI18n();
  const [jobStatus, setJobStatus] = useState<Partial<Record<AgentJob, JobStatus | null>>>({});
  const [showDid, setShowDid] = useState(false);
  const [showTips, setShowTips] = useState(false);
  const [server, setServer] = useState<Awaited<ReturnType<typeof api.aiStatus>> | null>(null);

  // What the server can do (browser for page printouts, OpenAlex key): read once.
  useEffect(() => {
    let live = true;
    api
      .aiStatus()
      .then((status) => live && setServer(status))
      .catch(() => undefined);

    return () => {
      live = false;
    };
  }, []);

  const usesOpenAlex = jobs.some((job) => ["citations", "nobel", "peers"].includes(job));
  const jobKey = jobs.join(",");
  const jobsRunning = jobs.some((job) => jobStatus[job]?.state === "running");

  // Read research progress; keep reading while a job is working.
  useEffect(() => {
    if (jobs.length === 0) return;

    let live = true;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const read = async () => {
      try {
        const result = await api.agentJobs(petitionId);

        if (!live) return;

        setJobStatus(result.jobs);

        if (jobs.some((job) => result.jobs[job]?.state === "running")) {
          timer = setTimeout(() => void read(), 3000);
        }
      } catch {
        // Progress is advisory.
      }
    };

    void read();

    return () => {
      live = false;

      if (timer) clearTimeout(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [petitionId, jobKey, refreshKey, running]);

  const needs = [
    ...requirements.filter((req) => !req.satisfied && !req.optionalEmpty).map((req) => `Fill in: ${t(req.labelKey)}.`),
    ...warnings.filter((warning) => warning.level !== "info").map((warning) => warning.message),
    ...(pipeline?.needs ?? []),
    ...jobs.flatMap((job) => {
      const status = jobStatus[job];

      if (!status) return [];
      if (status.state === "needs_claude" || status.state === "failed") return [status.message];

      return status.needs ?? [];
    }),
  ];
  const uniqueNeeds = [...new Set(needs)];
  const did = [
    ...(pipeline?.did ?? []),
    ...jobs.flatMap((job) => (jobStatus[job]?.log ?? []).filter((line) => !(jobStatus[job]?.needs ?? []).includes(line))),
  ];
  const working = running || Boolean(pipeline?.running) || jobsRunning;
  const workingOn = runPhase ?? jobs.map((job) => jobStatus[job]).find((status) => status?.state === "running")?.message ?? (pipeline?.running ? "Updating your publication tables…" : "Working…");

  return (
    <div className="card overflow-hidden" aria-live="polite">
      <div className="flex flex-wrap items-center justify-between gap-3 p-4">
        <div className="flex min-w-0 items-center gap-2.5">
          {working ? (
            <span className="h-3 w-3 shrink-0 animate-spin rounded-full border-2 border-brand-200 border-t-brand-600" aria-hidden />
          ) : uniqueNeeds.length > 0 ? (
            <span className="h-2.5 w-2.5 shrink-0 rounded-full bg-amber-500" aria-hidden />
          ) : (
            <span className="h-2.5 w-2.5 shrink-0 rounded-full bg-emerald-500" aria-hidden />
          )}
          <p className="text-sm font-medium text-ink">
            {working
              ? `Elpis is working: ${workingOn}`
              : uniqueNeeds.length > 0
                ? `Needs you: ${uniqueNeeds.length} ${uniqueNeeds.length === 1 ? "thing" : "things"} to do`
                : "Up to date: nothing needs you here"}
          </p>
        </div>
        <button type="button" className="btn-primary px-4 py-1.5 text-sm" onClick={onRun} disabled={working}>
          {working ? "Working…" : runLabel}
        </button>
      </div>

      {server && !server.pageCapture.ok ? (
        <p className="border-t border-amber-100 bg-amber-50 px-4 py-2 text-xs text-amber-900">
          Web pages can&apos;t be printed as PDFs on this server, so they are filed as text printouts. {server.pageCapture.fix}
        </p>
      ) : null}
      {server && usesOpenAlex && !server.openalexKey ? (
        <p className="border-t border-stone-100 bg-stone-50 px-4 py-2 text-xs text-ink-soft">
          OpenAlex (citations, Nobel and h-index research) is using the small free budget shared by your network. Add a free OPENALEX_API_KEY (openalex.org/settings/api) to the server so it doesn&apos;t run out mid-run.
        </p>
      ) : null}
      {runError ? <p className="border-t border-red-100 bg-red-50 px-4 py-2 text-sm text-red-700">{runError}</p> : null}
      {!working && runSummary ? <p className="border-t border-stone-100 px-4 py-2 text-sm text-emerald-800">{runSummary}</p> : null}
      {pipeline?.error ? <p className="border-t border-red-100 bg-red-50 px-4 py-2 text-xs text-red-700">{pipeline.error}</p> : null}

      {uniqueNeeds.length > 0 ? (
        <div className="border-t border-stone-100 px-4 py-3">
          <p className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-ink-faint">What you need to do</p>
          <ul className="space-y-1.5">
            {uniqueNeeds.map((need) => (
              <li key={need} className="flex gap-2 text-sm text-ink">
                <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-amber-500" aria-hidden />
                <span>{need}</span>
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      {did.length > 0 || jobs.length > 0 ? (
        <div className="border-t border-stone-100 px-4 py-2">
          <button type="button" className="text-xs font-medium text-ink-soft hover:text-ink" onClick={() => setShowDid((open) => !open)} aria-expanded={showDid}>
            {showDid ? "▾" : "▸"} What Elpis did{did.length > 0 ? ` (${did.length})` : ""}
          </button>
          {showDid ? (
            <ul className="mt-2 space-y-1 text-xs text-ink-soft">
              {jobs.map((job) => {
                const status = jobStatus[job];

                return (
                  <li key={job} className="font-medium text-ink">
                    {AGENT_JOB_LABEL[job]}:{" "}
                    <span className="font-normal text-ink-soft">
                      {!status ? "not run yet" : status.state === "running" ? `working (${status.done} of ${status.total})` : status.message}
                    </span>
                  </li>
                );
              })}
              {did.map((line, index) => (
                <li key={`${index}-${line}`}>{line}</li>
              ))}
            </ul>
          ) : null}
        </div>
      ) : null}

      {tips.length > 0 ? (
        <div className="border-t border-stone-100 px-4 py-2">
          <button type="button" className="text-xs font-medium text-ink-soft hover:text-ink" onClick={() => setShowTips((open) => !open)} aria-expanded={showTips}>
            {showTips ? "▾" : "▸"} Good to know
          </button>
          {showTips ? (
            <ul className="mt-2 space-y-1 text-xs text-ink-soft">
              {tips.map((key) => (
                <li key={key}>{t(key)}</li>
              ))}
            </ul>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
