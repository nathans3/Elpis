"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useI18n } from "@/lib/i18n/context";
import { api, ApiError } from "@/lib/api/client";
import { getCriterion, tableOwnerKey } from "@/lib/criteria/registry";
import {
  evaluateCompletion,
  rowsForCriterion,
} from "@/lib/criteria/completion";
import { getTask, listNavTasksFor, type AgentTaskDefinition } from "@/lib/agents/catalog";
import { draftSection, draftTask } from "@/lib/drafting/engine";
import { groupRowsByTable } from "@/lib/drafting/context";
import { POLICY_MANUAL_REF_TAG, POLICY_MANUAL_TAG } from "@/lib/drafting/publications";
import type { ApplicantProfile } from "@/lib/drafting/context";
import { resolveApplicantRecord, toApplicantProfile } from "@/lib/records/profile";
import { publicationIndex } from "@/lib/pipeline/views";
import type {
  EvidenceItem,
  EvidenceRow,
  SectionDraft,
} from "@/lib/types";
import { SectionStatus } from "./SectionStatus";
import type { PipelineReport } from "./PipelineStatusBar";
import { autoRunJobs, runJobToEnd } from "@/lib/api/agents";
import { PART_BUILD, presentSources, SOURCES } from "@/lib/records/build-map";
import { AGENT_JOB_LABEL, type AgentJob } from "@/lib/research/job-types";
import { InputsEditor } from "./InputsEditor";
import { InfoTip } from "@/components/InfoTip";
import { PART_TONE, partOwns, partStatus } from "@/lib/agents/part-status";
import { TableEditor } from "./TableEditor";
import { ResearchPanel } from "./ResearchPanel";
import { PreviewRenderer } from "@/components/PreviewRenderer";
import { assembleLetter } from "@/lib/documents/letter";
import { exhibitMapOf } from "@/lib/exhibits/engine";
import { PipelineStatusBar } from "./PipelineStatusBar";
import { PriorFindingsPanel } from "./PriorFindingsPanel";
import { NewsCoveragePanel } from "./NewsCoveragePanel";
import { RankingPanel } from "./RankingPanel";
import { QuotePanel } from "./QuotePanel";
import { CitationHistoryPanel } from "./CitationHistoryPanel";
import { CitationsPanel } from "./CitationsPanel";
import { FcrPanel } from "./FcrPanel";
import { NobelPanel } from "./NobelPanel";
import { InstitutionsPanel } from "./InstitutionsPanel";
import { ScholarRanksPanel } from "./ScholarRanksPanel";
import { PercentilePanel } from "./PercentilePanel";
import { PeersPanel } from "./PeersPanel";
import { PagesToSavePanel } from "./PagesToSavePanel";
import { SustainedReviewsPanel } from "./SustainedReviewsPanel";
import { ReviewedJournalsPanel } from "./ReviewedJournalsPanel";
import { ArgumentPanel } from "./ArgumentPanel";
import { normalizeJournalName } from "@/lib/research/journals";
import { normalizeText } from "@/lib/pipeline/text";

/** Sections whose content the background publication agents produce. */
const PIPELINE_CRITERIA = new Set([
  "authorship",
  "continued_work",
  "original_contributions",
  "top_of_field",
]);

/**
 * Agent workspace: one criterion (section) with nested checklist tasks.
 * Tables stay live so the petition-style preview updates as rows are added.
 * Run one task, the whole agent, or regenerate after new evidence.
 */
export function AgentWorkspace({
  petitionId,
  criterionKey,
}: {
  petitionId: string;
  criterionKey: string;
}) {
  const { t } = useI18n();
  const router = useRouter();
  const search = useSearchParams();
  const taskId = search.get("task");
  const criterion = getCriterion(criterionKey);
  const parts = listNavTasksFor(criterionKey);
  // A section without sub-parts is always shown whole (an old ?task= link
  // to its single part opens the section itself).
  const activeTask = taskId && parts.length > 0 ? getTask(criterionKey, taskId) : undefined;

  const [evidence, setEvidence] = useState<EvidenceItem[]>([]);
  const [allRows, setAllRows] = useState<EvidenceRow[]>([]);
  const [inputs, setInputs] = useState<Record<string, string>>({});
  const [discipline, setDiscipline] = useState("");
  const [pipelineSignal, setPipelineSignal] = useState(0);
  const [profileFacts, setProfileFacts] = useState<ApplicantProfile>({
    fullName: "The petitioner",
    field: "the field",
    employer: null,
    jobTitle: null,
  });
  const [allInputs, setAllInputs] = useState<Record<string, Record<string, string>>>({});
  const present = useMemo(() => presentSources(allRows, allInputs), [allRows, allInputs]);
  const [draft, setDraft] = useState<SectionDraft | null>(null);
  const [loading, setLoading] = useState(true);
  const [running, setRunning] = useState(false);
  const [runError, setRunError] = useState<string | null>(null);
  const [runPhase, setRunPhase] = useState<string | null>(null);
  const [runSummary, setRunSummary] = useState<string | null>(null);
  const [barKey, setBarKey] = useState(0);
  const [pipelineReport, setPipelineReport] = useState<PipelineReport | null>(null);

  const load = useCallback(async () => {
    const [ev, rw, allInputs, existingDraft] = await Promise.all([
      api.listEvidence(petitionId),
      api.listRows(petitionId),
      api.getInputs(petitionId),
      api.getDraft(petitionId, criterionKey, taskId ?? undefined),
    ]);
    setEvidence(ev);
    setAllRows(rw);
    setInputs(allInputs[criterionKey] ?? {});
    setDiscipline(allInputs.authorship?.discipline_area ?? "");
    setAllInputs(allInputs);
    setProfileFacts(toApplicantProfile(resolveApplicantRecord(allInputs)));
    setDraft(existingDraft);
    setLoading(false);
  }, [petitionId, criterionKey, taskId]);

  useEffect(() => {
    setLoading(true);
    void load();
  }, [load]);

  const rowsByTable = useMemo(
    () => rowsForCriterion(criterionKey, allRows),
    [criterionKey, allRows],
  );

  const completion = useMemo(
    () => evaluateCompletion({ criterionKey, inputs, rowsByTable }),
    [criterionKey, inputs, rowsByTable],
  );

  const liveDraft = useMemo(() => {
    const input = {
      criterionKey,
      profile: profileFacts,
      inputs,
      // Same grouping the server uses: every table of the petition, so
      // sections can cite intake and pipeline tables owned elsewhere.
      rowsByTable: { ...groupRowsByTable(allRows), ...rowsByTable },
      evidence,
    };

    if (activeTask) {
      return draftTask(activeTask, input);
    }

    return draftSection(input);
  }, [activeTask, allRows, criterionKey, evidence, inputs, profileFacts, rowsByTable]);

  // The preview is always drafted live from the current record (the same
  // deterministic builders the export uses), so every edit shows at once.
  // A saved draft only adds its extra notes (e.g. an AI review).
  const previewDraft = useMemo(() => {
    const extra = (draft?.warnings ?? []).filter((warning) => warning.level === "info");
    const seen = new Set(liveDraft.warnings.map((warning) => warning.message));

    return { ...liveDraft, warnings: [...liveDraft.warnings, ...extra.filter((warning) => !seen.has(warning.message))] };
  }, [draft, liveDraft]);

  // Exhibits are numbered by first citation across the whole letter, so the
  // preview assembles the letter (pure, in the browser) to show the filed numbers.
  const letterExhibits = useMemo(() => {
    const letter = assembleLetter({
      title: "",
      applicant: profileFacts,
      inputs: { ...allInputs, [criterionKey]: inputs },
      rows: allRows,
      evidence,
    });

    return { exhibits: exhibitMapOf(letter.exhibitIndex), italicTerms: letter.italicTerms };
  }, [allInputs, allRows, criterionKey, evidence, inputs, profileFacts]);

  const refreshData = useCallback(() => {
    void load();
    router.refresh();
  }, [load, router]);

  // Results are kept current without waiting: once the section's data is
  // loaded, any of its research jobs that never ran, or whose input data
  // changed since its last run, starts by itself (one worker per petition).
  useEffect(() => {
    if (loading) return;

    const jobs = SECTION_JOBS[criterionKey] ?? [];

    if (jobs.length > 0) {
      autoRunJobs(petitionId, jobs, { rows: allRows, inputs: allInputs }, () => {
        void load();
        setBarKey((value) => value + 1);
      });
    }
  }, [loading, allRows, allInputs, criterionKey, petitionId, load]);

  const publications = useMemo(
    () => allRows.filter((row) => row.tableKey === "publications"),
    [allRows],
  );
  const publicationNumbers = useMemo(
    () =>
      new Map(
        [...publicationIndex(publications).values()].map((pub) => [pub.rowId, pub.number]),
      ),
    [publications],
  );

  const onTableChanged = useCallback(
    (tableKey: string) => {
      refreshData();

      // New or edited publications feed every derived table: re-run the
      // agents in the background.
      if (["publications", "nobel_papers", "peers", "manuscript_reviews"].includes(tableKey)) {
        setPipelineSignal((value) => value + 1);
      }
    },
    [refreshData],
  );

  const policyManualAttached = evidence.some(
    (item) =>
      item.criterionKeys.includes(POLICY_MANUAL_REF_TAG) ||
      item.criterionKeys.includes(POLICY_MANUAL_TAG),
  );



  /**
   * Run: re-read everything this section depends on, then rebuild it.
   * Sections fed by the publication agents (PubMed, co-authors, rankings, or
   * reviews / Nobel papers / peers) first re-run those agents and wait for
   * them, so new evidence and table edits are picked up; then the section is
   * drafted again from the current tables and documents, the workspace reloads,
   * and a line says what changed.
   */
  const run = async (scope: "task" | "section") => {
    setRunning(true);
    setRunError(null);
    setRunSummary(null);
    const before = { rows: allRows, evidence };
    let pipelineNote = "";

    try {
      if (usesPipeline) {
        setRunPhase("Re-reading your papers and tables (PubMed, co-authors, rankings)…");
        let result = await api.startPipeline(petitionId);
        const deadline = Date.now() + 6 * 60 * 1000;

        // Another run was already going: wait for it (it picks up the newest data).
        while (result.running && Date.now() < deadline) {
          await new Promise((resolve) => setTimeout(resolve, 3000));
          const polled = await api.getPipeline(petitionId);
          result = { running: polled.running, status: polled.status ?? result.status };
        }

        const state = result.status?.state;
        pipelineNote =
          state === "failed"
            ? " Some publication agents could not finish (see the status above)."
            : state === "needs_review"
              ? " Some publication results need your check (see the status above)."
              : "";
        setBarKey((value) => value + 1);
      }

      // The research agents that feed this section (decision findings,
      // board pages, journal About pages, news coverage).
      for (const job of sectionJobs) {
        setRunPhase(`${AGENT_JOB_LABEL[job]}…`);
        const result = await runJobToEnd(petitionId, job);

        if (result?.state === "failed") pipelineNote += ` ${result.message}`;
      }

      setRunPhase("Rewriting this section from your current tables and documents…");
      const result = await api.runTask(petitionId, criterionKey, {
        scope,
        taskId: scope === "task" ? activeTask?.id : undefined,
      });
      setDraft(result.draft);
      const [freshEvidence, freshRows] = await Promise.all([api.listEvidence(petitionId), api.listRows(petitionId)]);
      await load();
      router.refresh();
      setRunSummary(describeRun(before, { rows: freshRows, evidence: freshEvidence }, tableKeysOfSection) + pipelineNote);
    } catch (err) {
      setRunError(
        err instanceof ApiError
          ? `The run failed (${err.code})${err.message && err.message !== err.code ? `: ${err.message}` : ""}. Nothing was lost; try again.`
          : err instanceof Error
            ? `The run failed: ${err.message}`
            : "The run failed. Try again.",
      );
    } finally {
      setRunning(false);
      setRunPhase(null);
    }
  };

  if (!criterion) {
    return <p className="text-sm text-red-600">Unknown criterion.</p>;
  }

  if (loading) {
    return <p className="text-sm text-ink-faint">{t("common.loading")}</p>;
  }

  const basis =
    criterion.basis.kind === "regulatory" ? criterion.basis.citation : null;

  const visibleTables = (activeTask
    ? activeTask.sources.map((source) => {
        const owner = getCriterion(source.criterionKey);
        const table =
          owner?.tables.find((entry) => entry.key === source.tableKey) ??
          owner?.sharedTables?.find((entry) => entry.table.key === source.tableKey)
            ?.table;

        return table
          ? { ownerKey: source.criterionKey, table }
          : null;
      })
    : [
        ...criterion.tables.map((table) => ({
          ownerKey: criterionKey,
          table,
        })),
        ...(criterion.sharedTables ?? []).map((entry) => ({
          ownerKey: entry.sourceCriterionKey,
          table: entry.table,
        })),
      ]
  ).filter((entry) => !entry?.table.internal);

  // A part shows only its own fields and checklist items; the section view
  // (no part selected) shows everything put together.
  const visibleFields = activeTask
    ? criterion.inputs.filter((field) => (activeTask.inputIds ?? []).includes(field.id))
    : criterion.inputs;
  const showInputs = visibleFields.length > 0;
  const visibleRequirements = activeTask
    ? completion.requirements.filter((requirement) => partOwns(activeTask, requirement.id))
    : completion.requirements;
  const partsWithStatus = parts.map((part) => ({ part, ...partStatus(part, completion.requirements, allRows, inputs) }));
  // Tables of this section (for the run summary), and whether the
  // publication agents feed it (directly, or through reviews, Nobel papers or peers).
  const tableKeysOfSection = new Set([
    ...visibleTables.flatMap((entry) => (entry ? [entry.table.key] : [])),
    ...criterion.tables.map((table) => table.key),
    ...(criterion.sharedTables ?? []).map((entry) => entry.table.key),
  ]);
  const sectionJobs = SECTION_JOBS[criterionKey] ?? [];
  const usesPipeline = PIPELINE_CRITERIA.has(criterionKey) || [...tableKeysOfSection].some((key) => PIPELINE_FEED_TABLES.has(key));
  const showPipeline =
    usesPipeline &&
    (!activeTask || activeTask.sources.some((source) => PIPELINE_TABLES.has(source.tableKey) || PIPELINE_FEED_TABLES.has(source.tableKey)));
  const researchTasks = activeTask
    ? criterion.researchTasks.filter((task) => task.kind === activeTask.kind)
    : criterion.researchTasks;

  return (
    <div className="space-y-6 pb-16">
      <header>
        <div className="flex flex-wrap items-center gap-2">
          <h1 className="font-serif text-3xl tracking-tight text-ink">
            {activeTask ? t(activeTask.titleKey) : t(criterion.titleKey)}
          </h1>
          {basis ? (
            <span className="badge bg-slate-100 text-ink-faint">{basis}</span>
          ) : null}
        </div>
        <p className="mt-1 text-sm text-ink-soft">
          {activeTask ? t(activeTask.instructionKey) : t(criterion.summaryKey)}
        </p>
        {activeTask && PART_BUILD[activeTask.id] ? (
          <p className="mt-2 flex flex-wrap items-center gap-1.5 text-xs text-ink-soft">
            <span className="font-semibold">Built from:</span>
            {PART_BUILD[activeTask.id]!.from.map((source) => {
              const given = present.has(source);

              return (
                <Link
                  key={source}
                  href={`/petitions/${petitionId}/${SOURCES[source].href}`}
                  className={`badge ${given ? "bg-emerald-50 text-emerald-800" : "bg-slate-100 text-ink-faint hover:text-ink"}`}
                  title={given ? "Added" : `Not added yet: add it in ${SOURCES[source].where}`}
                >
                  {given ? "✓ " : "+ "}
                  {SOURCES[source].label}
                </Link>
              );
            })}
          </p>
        ) : null}
      </header>

      {activeTask ? (
        <Link href={`/petitions/${petitionId}/agents/${criterionKey}`} className="inline-flex items-center gap-1 text-xs font-medium text-brand-700 hover:underline">
          ← {t(criterion.titleKey)}: all parts together
        </Link>
      ) : null}

      {!activeTask && partsWithStatus.length > 0 ? (
        <div className="card overflow-hidden">
          <p className="border-b border-stone-200/80 px-4 py-3 text-sm font-semibold text-ink">Parts of this section</p>
          <ol className="divide-y divide-stone-100">
            {partsWithStatus.map(({ part, tone, label }, index) => (
              <li key={part.id}>
                <Link
                  href={`/petitions/${petitionId}/agents/${criterionKey}?task=${part.id}`}
                  className="flex items-center gap-3 px-4 py-2.5 text-sm transition hover:bg-stone-50"
                >
                  <span className="w-5 shrink-0 font-mono text-xs text-ink-faint">{index + 1}</span>
                  <span className="flex min-w-0 flex-1 items-center gap-1.5 text-ink">
                    {t(part.titleKey)}
                    <InfoTip text={t(`help.part.${part.id}`)} />
                  </span>
                  <span className={`badge shrink-0 ${PART_TONE[tone]}`}>{label}</span>
                  <span aria-hidden className="text-ink-faint">→</span>
                </Link>
              </li>
            ))}
          </ol>
        </div>
      ) : null}

      {criterionKey === "authorship" && !activeTask ? (
        <div className="card space-y-2 p-4 text-sm text-ink-soft">
          <p className="font-medium text-ink">{t("workspace.intake.title")}</p>
          <ol className="list-decimal space-y-1 pl-5">
            <li>{t("workspace.intake.publications")}</li>
            <li>{t("workspace.intake.presentations")}</li>
          </ol>
        </div>
      ) : null}

      {showPipeline ? (
        <PipelineStatusBar
          key={barKey}
          petitionId={petitionId}
          publicationNumbers={publicationNumbers}
          namedPublications={new Set(publications.filter((row) => (row.values.author_position ?? "").trim()).map((row) => row.id))}
          onFinished={refreshData}
          runSignal={pipelineSignal}
          onReport={setPipelineReport}
          headless
        />
      ) : null}

      <SectionStatus
        petitionId={petitionId}
        requirements={visibleRequirements}
        warnings={previewDraft.warnings}
        tips={activeTask ? [] : criterion.cautionKeys}
        pipeline={showPipeline ? pipelineReport : null}
        jobs={sectionJobs}
        running={running}
        runPhase={runPhase}
        runSummary={runSummary}
        runError={runError}
        runLabel={activeTask ? t("workspace.runTask") : "Run this section"}
        onRun={() => void run(activeTask ? "task" : "section")}
        refreshKey={barKey}
      />

      <PagesToSavePanel petitionId={petitionId} criterion={criterionKey} refreshKey={barKey} onChanged={() => refreshData()} />

      {criterionKey === "continued_work" ? (
        <div className="card flex flex-wrap items-center justify-between gap-3 p-4 text-sm">
          <div className="max-w-2xl space-y-1 text-ink-soft">
            <p className="font-medium text-ink">Nothing to type here: Elpis writes this section from your documents.</p>
            <p>
              <strong className="font-medium text-ink">Employment letter</strong> uses your employment letter and the employer and job title read from
              it (or your CV). <strong className="font-medium text-ink">Personal statement</strong> uses your field and position, and the U.S.
              institutions of your co-authors, read from PubMed.
            </p>
          </div>
          <Link href={`/petitions/${petitionId}/record#profile`} className="btn-secondary px-3 py-1.5 text-xs">
            Check your employment letter
          </Link>
        </div>
      ) : null}

      {criterionKey === "original_contributions" &&
      (!activeTask || activeTask.id === "funding_agencies") ? (
        <div className="card flex flex-wrap items-center justify-between gap-3 p-4 text-sm">
          <div>
            <p className="font-medium text-ink">USCIS Policy Manual excerpt</p>
            <p className="text-xs text-ink-faint">
              Cited in the funding paragraph. Attach it once in the reference library.
            </p>
          </div>
          {policyManualAttached ? (
            <span className="badge bg-emerald-50 text-emerald-800">✓ Attached</span>
          ) : (
            <Link href={`/petitions/${petitionId}/record#references`} className="btn-secondary px-3 py-1.5 text-xs">
              Open reference library
            </Link>
          )}
        </div>
      ) : null}


      {showInputs && visibleFields.length > 0 ? (
        <InputsEditor
          petitionId={petitionId}
          criterionKey={criterionKey}
          fields={visibleFields}
          initial={inputs}
          evidence={evidence}
          onUploaded={() => refreshData()}
          onSaved={() => {
            refreshData();

            // The discipline setting changes which Scimago categories count.
            if (criterionKey === "authorship") {
              setPipelineSignal((value) => value + 1);
            }
          }}
        />
      ) : null}

      {visibleTables.map((entry) => {
        if (!entry) {
          return null;
        }

        const owner = tableOwnerKey(entry.ownerKey, entry.table.key);
        const tableRows = allRows.filter(
          (row) => row.tableKey === entry.table.key,
        );

        // Setup tables (publications, reviews) are edited in Setup; the
        // results-only sections show what Elpis made of them instead.
        if (
          !activeTask &&
          ["publications", "manuscript_reviews"].includes(entry.table.key) &&
          ["major_significance", "sustained_acclaim", "top_of_field"].includes(criterionKey)
        ) {
          return null;
        }

        // News coverage is found by Elpis: results, not tables to fill.
        if (entry.table.key === "media_summaries") {
          return null;
        }

        if (entry.table.key === "media_coverage") {
          return <NewsCoveragePanel key={`${owner}:${entry.table.key}`} petitionId={petitionId} rows={allRows} onChanged={() => refreshData()} />;
        }

        // Papers citing the petitioner's work: found and read by Elpis (results only).
        if (entry.table.key === "citing_works" || entry.table.key === "selective_recognitions") {
          return (
            <CitationsPanel
              key={`${owner}:${entry.table.key}`}
              petitionId={petitionId}
              rows={allRows}
              index={allInputs.citation_index}
              mode={entry.table.key === "citing_works" ? "cited" : "selective"}
              onChanged={() => refreshData()}
            />
          );
        }

        // Citation metrics are results only: FCR from Dimensions here (percentiles in VI).
        if (entry.table.key === "publication_metrics" && criterionKey === "major_significance") {
          return <FcrPanel key={`${owner}:${entry.table.key}`} petitionId={petitionId} rows={allRows} onChanged={() => refreshData()} />;
        }

        if (entry.table.key === "institutions") {
          return <InstitutionsPanel key={`${owner}:${entry.table.key}`} petitionId={petitionId} rows={allRows} employer={allInputs.records?.employer ?? ""} onChanged={() => refreshData()} />;
        }

        if (entry.table.key === "publication_metrics" && criterionKey === "top_of_field") {
          return <PercentilePanel key={`${owner}:${entry.table.key}`} petitionId={petitionId} rows={allRows} evidenceId={allInputs.top_of_field?.beamplot_evidence} onChanged={() => refreshData()} />;
        }

        if (entry.table.key === "peers") {
          return <PeersPanel key={`${owner}:${entry.table.key}`} petitionId={petitionId} rows={allRows} inputs={allInputs.top_of_field ?? {}} onChanged={() => refreshData()} />;
        }

        if (entry.table.key === "nobel_papers") {
          return <NobelPanel key={`${owner}:${entry.table.key}`} petitionId={petitionId} rows={allRows} inputs={allInputs.major_significance ?? {}} onChanged={() => refreshData()} />;
        }

        // Reviewer selection: only the journals the petitioner reviewed for.
        if (entry.table.key === "journal_profiles" && activeTask?.id === "reviewer_selection") {
          return <ReviewedJournalsPanel key={`${owner}:${entry.table.key}`} petitionId={petitionId} rows={allRows} evidence={evidence} onChanged={() => refreshData()} />;
        }

        // Very selective journals (VI.C): the published journals' acceptance rates (rates job).
        if (entry.table.key === "journal_profiles" && criterionKey === "top_of_field") {
          return <ReviewedJournalsPanel key={`${owner}:${entry.table.key}`} mode="published" petitionId={petitionId} rows={allRows} evidence={evidence} onChanged={() => refreshData()} />;
        }

        if (entry.table.key === "prior_findings") {
          return (
            <PriorFindingsPanel
              key={`${owner}:${entry.table.key}`}
              petitionId={petitionId}
              rows={tableRows}
              criteria={activeTask?.id === "original_uscis" ? ["original_contributions"] : [criterionKey]}
              hasDecision={allRows.some((row) => row.tableKey === "prior_petitions" && row.evidenceItemIds.length > 0) || Boolean(allInputs.records?.prior_decision)}
              onChanged={() => refreshData()}
            />
          );
        }

        if (entry.table.key === "journal_rankings") {
          return (
            <div key={`${owner}:${entry.table.key}`} id="journal-rankings" className="space-y-6">
            {criterionKey === "top_of_field" ? <ScholarRanksPanel petitionId={petitionId} rows={allRows} onChanged={() => refreshData()} /> : null}
            <RankingPanel
              key={`${owner}:${entry.table.key}`}
              petitionId={petitionId}
              rows={tableRows}
              // Published and reviewed journals are both ranked (VI.D, VI.F).
              publications={[
                ...publications,
                ...allRows.filter((row) => row.tableKey === "manuscript_reviews"),
              ]}
              evidence={evidence}
              discipline={discipline}
              onChanged={() => refreshData()}
            />
            </div>
          );
        }

        return (
          <TableEditor
            key={`${owner}:${entry.table.key}`}
            petitionId={petitionId}
            criterionKey={owner}
            table={entry.table}
            rows={tableRows}
            evidence={evidence}
            publications={publications}
            onChanged={onTableChanged}
            review={allInputs.review}
            onReviewChanged={(review) => setAllInputs((prev) => ({ ...prev, review }))}
          />
        );
      })}

      {criterionKey === "judging" ? (
        <QuotePanel
          petitionId={petitionId}
          title="How each journal describes itself"
          hint="Elpis quotes each board journal's own description from its About page. It completes the sentence: I serve on the Editorial Board of the peer-reviewed international journal, X, which is “…”."
          subjectType="journal"
          kind="about"
          autoJob="journals"
          subjects={uniqueSubjects(allRows.filter((row) => row.tableKey === "editorial_boards"))}
          rows={allRows}
          evidence={evidence}
          onChanged={() => refreshData()}
        />
      ) : null}

      {criterionKey === "original_contributions" && (!activeTask || activeTask.id === "journals_original") ? (
        <>
          <QuotePanel
            petitionId={petitionId}
            title="Journals that accept only original work"
            hint="For each journal you published in, Elpis quotes the line from the journal's own About or editorial-policy page saying it publishes only original work (up to five are used in the letter)."
            subjectType="journal"
            kind="originality"
            autoJob="journals"
            subjects={uniqueSubjects(publications)}
            rows={allRows}
            evidence={evidence}
            onChanged={() => refreshData()}
          />
          <QuotePanel
            petitionId={petitionId}
            title="Conferences that accept only original work"
            hint="For each conference you presented at, Elpis finds its call for abstracts or submission guidelines and quotes the line requiring original, unpublished work, with the page filed as the exhibit."
            subjectType="conference"
            kind="originality"
            autoJob="conferences"
            subjects={uniqueConferences(allRows.filter((row) => row.tableKey === "presentations"))}
            rows={allRows}
            evidence={evidence}
            onChanged={() => refreshData()}
          />
        </>
      ) : null}

      {criterionKey === "sustained_acclaim" && (!activeTask || activeTask.id === "sustained_reviews") ? (
        <SustainedReviewsPanel petitionId={petitionId} rows={allRows} onChanged={() => refreshData()} />
      ) : null}

      {["major_significance", "top_of_field", "prospective_benefit"].includes(criterionKey) ? (
        <ArgumentPanel
          petitionId={petitionId}
          criterionKey={criterionKey}
          taskId={activeTask?.id}
          onChanged={() => refreshData()}
        />
      ) : null}

      {criterionKey === "major_significance" && (!activeTask || activeTask.id === "citation_history") ? (
        <CitationHistoryPanel petitionId={petitionId} inputs={allInputs.major_significance ?? {}} onChanged={() => refreshData()} />
      ) : null}

      {criterionKey === "major_significance" && (!activeTask || activeTask.id === "journals_significance") ? (
        <QuotePanel
          petitionId={petitionId}
          title="Journals that accept only significant work"
          hint="For each journal you published in, Elpis quotes the line from the journal's own About or editorial-policy page saying it publishes significant or important work (up to five are used)."
          subjectType="journal"
          kind="significance"
          autoJob="journals"
          subjects={uniqueSubjects(publications)}
          rows={allRows}
          evidence={evidence}
          onChanged={() => refreshData()}
        />
      ) : null}

      {criterionKey === "major_significance" && (!activeTask || activeTask.id === "reviewer_selection") ? (
        <QuotePanel
          petitionId={petitionId}
          title="How each journal selects its reviewers"
          hint="For each journal you reviewed for, Elpis quotes the journal's or publisher's own reviewer-selection criteria (ideally that reviewers must have made a significant contribution to the field), with the page filed as the exhibit."
          subjectType="journal"
          kind="reviewer_criteria"
          autoJob="reviewers"
          subjects={uniqueSubjects(allRows.filter((row) => row.tableKey === "manuscript_reviews"))}
          rows={allRows}
          evidence={evidence}
          onChanged={() => refreshData()}
        />
      ) : null}


      {researchTasks.map((task) => (
        <ResearchPanel
          key={task.kind}
          petitionId={petitionId}
          criterionKey={criterionKey}
          labelKey={task.labelKey}
          kind={task.kind}
          onSourceAdded={() => refreshData()}
        />
      ))}

      <section className="overflow-hidden rounded-2xl border border-stone-300 bg-[#f7f4ee] shadow-sm">
        <div className="border-b border-[color:var(--hairline)] px-6 py-3">
          <p className="text-[13px] font-medium text-ink-faint">
            {t("workspace.livePreview")}
          </p>
          <p className="text-xs text-ink-faint">{t("workspace.previewHint")}</p>
        </div>
        {/* White "paper" at letter width, like the exported page. */}
        <div className="px-3 py-6 sm:px-6">
          <div className="mx-auto max-w-[816px] bg-white px-6 py-8 shadow-[0_1px_3px_rgba(0,0,0,0.12)] ring-1 ring-stone-200 sm:px-[60px]">
          {previewDraft.blocks.length > 0 ? (
            <PreviewRenderer blocks={previewDraft.blocks} evidence={evidence} inputs={allInputs} letterExhibits={letterExhibits.exhibits} italicTerms={letterExhibits.italicTerms} />
          ) : (
            <p className="font-sans text-sm text-ink-faint">{t("workspace.noPreview")}</p>
          )}
          </div>
        </div>
      </section>
    </div>
  );
}

/** Tables the background publication agents fill. */
const PIPELINE_TABLES = new Set(["publications", "publication_authors", "publication_grants", "publication_metrics", "journal_rankings"]);

/** Research jobs that feed each section (run by its Run button). */
const SECTION_JOBS: Record<string, AgentJob[]> = {
  judging: ["decisions", "references", "boards", "journals"],
  authorship: ["decisions", "references"],
  original_contributions: ["decisions", "references", "journals", "conferences", "news"],
  major_significance: ["decisions", "references", "citations", "letters", "dimensions", "nobel", "journals", "reviewers", "news"],
  sustained_acclaim: ["decisions", "references", "reviewers"],
  top_of_field: ["decisions", "references", "peers", "institutions", "rates", "scholar", "citations"],
};

/** User tables the publication agents read (editing them re-runs the agents). */
const PIPELINE_FEED_TABLES = new Set(["publications", "manuscript_reviews", "nobel_papers", "peers"]);

/** "Done at 14:02. Picked up 2 new PDFs and 3 table changes; the section was rebuilt." */
function describeRun(
  before: { rows: EvidenceRow[]; evidence: EvidenceItem[] },
  after: { rows: EvidenceRow[]; evidence: EvidenceItem[] },
  tableKeys: Set<string>,
): string {
  const time = new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  const mine = (rows: EvidenceRow[]) => new Map(rows.filter((row) => tableKeys.has(row.tableKey)).map((row) => [row.id, row]));
  const was = mine(before.rows);
  const now = mine(after.rows);
  let added = 0;
  let changed = 0;

  for (const [id, row] of now) {
    const old = was.get(id);

    if (!old) added += 1;
    else if (JSON.stringify(old.values) !== JSON.stringify(row.values) || old.evidenceItemIds.join() !== row.evidenceItemIds.join()) changed += 1;
  }

  const removed = [...was.keys()].filter((id) => !now.has(id)).length;
  const known = new Set(before.evidence.map((item) => item.id));
  const newPdfs = after.evidence.filter((item) => item.deletedAt === null && !known.has(item.id)).length;
  const parts = [
    newPdfs > 0 ? `${newPdfs} new PDF${newPdfs === 1 ? "" : "s"}` : "",
    added > 0 ? `${added} new row${added === 1 ? "" : "s"}` : "",
    changed > 0 ? `${changed} updated row${changed === 1 ? "" : "s"}` : "",
    removed > 0 ? `${removed} removed row${removed === 1 ? "" : "s"}` : "",
  ].filter(Boolean);

  return parts.length > 0
    ? `Done at ${time}. Picked up ${parts.join(", ")}; the section was rebuilt from your current tables and documents.`
    : `Done at ${time}. Everything was re-read and the section was rebuilt; nothing had changed since the last run.`;
}

/** Whether a checklist item ("input:<id>" / "table:<key>") belongs to a part. */

/** Unique journals (by normalized key) named in a set of rows. */
/** Unique conferences from the presentations table (same key as the conferences job). */
function uniqueConferences(rows: EvidenceRow[]): { key: string; name: string }[] {
  const seen = new Map<string, string>();

  for (const row of [...rows].sort((a, b) => a.rowIndex - b.rowIndex)) {
    const name = row.values.conference?.trim() ?? "";
    const key = normalizeText(name);

    if (key && !seen.has(key)) {
      seen.set(key, name);
    }
  }

  return [...seen.entries()].map(([key, name]) => ({ key, name }));
}

function uniqueSubjects(rows: EvidenceRow[]): { key: string; name: string }[] {
  const seen = new Map<string, string>();

  for (const row of [...rows].sort((a, b) => a.rowIndex - b.rowIndex)) {
    const name = row.values.journal?.trim() ?? "";
    const key = normalizeJournalName(name);

    if (key && !seen.has(key)) {
      seen.set(key, name);
    }
  }

  return [...seen.entries()].map(([key, name]) => ({ key, name }));
}
