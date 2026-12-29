"use client";

import { InfoTip } from "@/components/InfoTip";
import { useCallback, useEffect, useRef, useState } from "react";
import { useI18n } from "@/lib/i18n/context";
import { api } from "@/lib/api/client";
import {
  PUBLICATION_STATUS_TEXT,
  type PipelineStatus,
  type PipelineStepKey,
  type StepState,
} from "@/lib/pipeline/status";

const STEP_ORDER: PipelineStepKey[] = ["journals", "pubmed", "metrics", "rankings", "drafts"];

const STATE_STYLE: Record<StepState, string> = {
  idle: "bg-slate-100 text-ink-faint",
  processing: "bg-sky-50 text-sky-800",
  done: "bg-emerald-50 text-emerald-800",
  needs_review: "bg-amber-50 text-amber-800",
  failed: "bg-red-50 text-red-700",
  skipped: "bg-slate-100 text-ink-faint",
};

const STATE_ICON: Record<StepState, string> = {
  idle: "○",
  processing: "◌",
  done: "✓",
  needs_review: "!",
  failed: "✕",
  skipped: "–",
};

/**
 * Live status of the background publication agents. Polls while a run is in
 * progress and calls `onFinished` once so the workspace reloads its tables.
 */
export interface PipelineReport {
  running: boolean;
  /** What the user must do, as plain sentences. */
  needs: string[];
  /** What the publication agents did. */
  did: string[];
  error: string | null;
  updatedAt: string | null;
}

export function PipelineStatusBar({
  petitionId,
  publicationNumbers,
  namedPublications,
  onFinished,
  runSignal = 0,
  onReport,
  headless = false,
}: {
  petitionId: string;
  /** Row id -> "Pub No." for labelling per-publication results. */
  publicationNumbers: Map<string, number>;
  /** Publications where the user has chosen their name since the last run. */
  namedPublications?: Set<string>;
  onFinished: () => void;
  /** Increment to start a run (e.g. after the publications table changed). */
  runSignal?: number;
  /** Report state to a parent that shows it (the section status card). */
  onReport?: (report: PipelineReport) => void;
  /** Draw nothing; only run, poll and report. */
  headless?: boolean;
}) {
  const { t } = useI18n();
  const [status, setStatus] = useState<PipelineStatus | null>(null);
  const [running, setRunning] = useState(false);
  const [starting, setStarting] = useState(false);
  const [pollError, setPollError] = useState<string | null>(null);
  const [startError, setStartError] = useState<string | null>(null);
  const lastRun = useRef<string | null>(null);
  const finishedRef = useRef(onFinished);
  finishedRef.current = onFinished;

  const poll = useCallback(async () => {
    try {
      const result = await api.getPipeline(petitionId);
      setStatus(result.status);
      setRunning(result.running || result.status?.state === "processing");

      const runId = result.status?.runId ?? null;
      const finished = result.status && result.status.state !== "processing";

      if (finished && runId && lastRun.current === `${runId}:processing`) {
        finishedRef.current();
      }

      lastRun.current = runId ? `${runId}:${result.status!.state}` : null;
      setPollError(null);
    } catch (error) {
      // Status is advisory; say so, but keep the workspace usable.
      setPollError(error instanceof Error ? error.message : "Could not read the status.");
    }
  }, [petitionId]);

  useEffect(() => {
    void poll();
  }, [poll]);

  useEffect(() => {
    if (!running) {
      return;
    }

    const timer = setInterval(() => void poll(), 2500);

    return () => clearInterval(timer);
  }, [poll, running]);

  const start = useCallback(async () => {
    setStarting(true);
    setRunning(true);
    lastRun.current = null;
    setStartError(null);
    const request = api.startPipeline(petitionId).catch((error: unknown) => {
      setStartError(error instanceof Error ? `The run could not start: ${error.message}` : "The run could not start.");

      return null;
    });
    // Let the server record "processing" before the first poll.
    setTimeout(() => void poll(), 600);
    await request;
    setStarting(false);
    await poll();
    finishedRef.current();
  }, [petitionId, poll]);

  const lastSignal = useRef(runSignal);

  useEffect(() => {
    if (runSignal !== lastSignal.current) {
      lastSignal.current = runSignal;
      void start();
    }
  }, [runSignal, start]);

  const flagged = (status?.publications ?? []).filter(
    (entry) =>
      entry.status !== "matched" || (entry.clientPosition === undefined && !namedPublications?.has(entry.pubRowId)),
  );
  const headline = running
    ? t("pipeline.running")
    : !status
      ? null
      : status.state === "done"
        ? t("pipeline.done")
        : status.state === "failed"
          ? t("pipeline.failed")
          : t("pipeline.needsReview");

  // Steps in run order, sorted into what needs the user, what is done, and
  // what had nothing to work on, so it is clear at a glance what is missing.
  const steps = STEP_ORDER.map((key) => ({ key, ...(status?.steps[key] ?? { state: "idle" as const }) }));
  const attention = steps.filter((step) => step.state === "needs_review" || step.state === "failed");
  const done = steps.filter((step) => step.state === "done");
  const waiting = steps.filter((step) => step.state === "processing");
  const skipped = steps.filter((step) => step.state === "skipped" || step.state === "idle");
  const publicationIssues = flagged.length > 0 && !running ? (
    <ul className="mt-2 space-y-1 border-l-2 border-amber-200 pl-3 text-xs text-amber-900">
      {flagged.map((entry) => (
        <li key={entry.pubRowId}>
          <span className="font-medium">Pub No. {publicationNumbers.get(entry.pubRowId) ?? "?"}</span>
          {entry.pmid ? ` (PMID ${entry.pmid})` : ""}:{" "}
          {entry.status === "matched"
            ? "Matched, but your name was not found among the authors — pick it so your own rows are not counted as collaborators"
            : PUBLICATION_STATUS_TEXT[entry.status]}
          {entry.status === "mismatch" && entry.pubmedTitle
            ? ` — PubMed title: “${entry.pubmedTitle}”${entry.pubmedYears?.length ? ` (${entry.pubmedYears.join(", ")})` : ""}`
            : ""}
        </li>
      ))}
    </ul>
  ) : null;

  // Plain sentences for the section status card.
  const reportRef = useRef(onReport);
  reportRef.current = onReport;
  const needs = running
    ? []
    : [
        ...flagged.map(
          (entry) =>
            `Paper ${publicationNumbers.get(entry.pubRowId) ?? "?"}${entry.pmid ? ` (PMID ${entry.pmid})` : ""}: ${
              entry.status === "matched" ? "your name was not found among its authors. Set “My place in the author list” in Your record → Publications." : PUBLICATION_STATUS_TEXT[entry.status]
            }`,
        ),
        ...attention.filter((step) => step.state === "failed").map((step) => `${t(`pipeline.step.${step.key}`)}: ${step.message ?? "failed"}. Run again.`),
      ];
  const did = done.map((step) => `${t(`pipeline.step.${step.key}`)}: ${step.message ?? "done"}`);
  const reportKey = JSON.stringify([running || starting, status?.runId, status?.state, needs, did, startError, pollError]);

  useEffect(() => {
    reportRef.current?.({ running: running || starting, needs, did, error: startError ?? pollError, updatedAt: status?.finishedAt ?? null });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reportKey]);

  if (headless) {
    return null;
  }

  return (
    <div className="card overflow-hidden" aria-live="polite">
      <div className="flex flex-wrap items-start justify-between gap-3 p-4">
        <div className="min-w-0">
          <p className="text-sm font-semibold text-ink">{t("pipeline.title")}</p>
          <p className="text-xs text-ink-faint">{t("pipeline.about")}</p>
        </div>
        <button type="button" className="btn-secondary px-3 py-1.5 text-xs" onClick={() => void start()} disabled={running || starting}>
          {running ? t("common.loading") : t("pipeline.rerun")}
        </button>
      </div>

      {startError || pollError ? (
        <p className="border-t border-red-100 bg-red-50 px-4 py-2 text-xs text-red-700">{startError ?? `Could not read the progress: ${pollError}`}</p>
      ) : null}

      {status ? (
        <div className="border-t border-stone-200/80 px-4 py-3">
          <div className="flex items-center justify-between text-xs">
            <span className="font-medium text-ink-soft">{headline}</span>
            <span className="font-mono text-ink-faint">
              {done.length} of {steps.length} done
            </span>
          </div>
          <div className="mt-2 flex h-1.5 gap-0.5 overflow-hidden rounded-full">
            {steps.map((step) => (
              <span key={step.key} className={`flex-1 ${BAR_COLOR[step.state]}`} title={t(`pipeline.step.${step.key}`)} />
            ))}
          </div>
        </div>
      ) : null}

      {attention.length > 0 || (flagged.length > 0 && !running) ? (
        <StepGroup title={t("pipeline.group.attention")} tone="attention">
          {attention.map((step) => (
            <StepRow key={step.key} label={t(`pipeline.step.${step.key}`)} about={t(`pipeline.stepAbout.${step.key}`)} state={step.state} message={step.message}>
              {step.key === "pubmed" ? publicationIssues : null}
            </StepRow>
          ))}
          {!attention.some((step) => step.key === "pubmed") && publicationIssues ? (
            <div className="text-xs">
              <p className="font-medium text-ink">Your publications</p>
              {publicationIssues}
            </div>
          ) : null}
        </StepGroup>
      ) : null}

      {waiting.length > 0 ? (
        <StepGroup title={t("pipeline.group.running")} tone="neutral">
          {waiting.map((step) => (
            <StepRow key={step.key} label={t(`pipeline.step.${step.key}`)} about={t(`pipeline.stepAbout.${step.key}`)} state={step.state} message={step.message} />
          ))}
        </StepGroup>
      ) : null}

      {done.length > 0 ? (
        <StepGroup title={t("pipeline.group.done")} tone="done">
          {done.map((step) => (
            <StepRow key={step.key} label={t(`pipeline.step.${step.key}`)} about={t(`pipeline.stepAbout.${step.key}`)} state={step.state} message={step.message} />
          ))}
        </StepGroup>
      ) : null}

      {skipped.length > 0 && status ? (
        <StepGroup title={t("pipeline.group.skipped")} tone="neutral">
          {skipped.map((step) => (
            <StepRow key={step.key} label={t(`pipeline.step.${step.key}`)} about={t(`pipeline.stepAbout.${step.key}`)} state={step.state} message={step.message} />
          ))}
        </StepGroup>
      ) : null}
    </div>
  );
}

const BAR_COLOR: Record<StepState, string> = {
  idle: "bg-stone-200",
  processing: "bg-sky-300 animate-pulse",
  done: "bg-emerald-500",
  needs_review: "bg-amber-400",
  failed: "bg-red-500",
  skipped: "bg-stone-200",
};

const GROUP_STYLE = {
  attention: "bg-amber-50/60 text-amber-900",
  done: "bg-white text-emerald-800",
  neutral: "bg-white text-ink-faint",
} as const;

function StepGroup({ title, tone, children }: { title: string; tone: keyof typeof GROUP_STYLE; children: React.ReactNode }) {
  return (
    <section className={`border-t border-stone-200/80 px-4 py-3 ${GROUP_STYLE[tone]}`}>
      <h4 className="mb-2 text-[13px] font-medium">{title}</h4>
      <ul className="space-y-2.5">{children}</ul>
    </section>
  );
}

function StepRow({
  label,
  about,
  state,
  message,
  children,
}: {
  label: string;
  about: string;
  state: StepState;
  message?: string;
  children?: React.ReactNode;
}) {
  return (
    <li className="flex gap-3 text-xs">
      <span className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[12px] font-medium ${STATE_STYLE[state]}`} aria-hidden>
        {STATE_ICON[state]}
      </span>
      <div className="min-w-0 flex-1">
        <p className="flex items-center gap-1.5 font-medium text-ink">
          {label}
          {message ? <InfoTip text={about} /> : null}
        </p>
        <p className="text-ink-soft">{message || about}</p>
        {children}
      </div>
    </li>
  );
}
