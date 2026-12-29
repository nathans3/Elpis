"use client";

import { runJobToEnd } from "@/lib/api/agents";
import { NewsCoveragePanel } from "./NewsCoveragePanel";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { useI18n } from "@/lib/i18n/context";
import { api } from "@/lib/api/client";
import { PROFILE_INPUTS, getCriterion } from "@/lib/criteria/registry";
import { PRESENTATIONS_TABLE, PRIOR_PETITIONS_TABLE, PUBLICATIONS_TABLE, RECOMMENDATION_LETTERS_TABLE, REVIEWS_TABLE } from "@/lib/criteria/tables";
import type { TableSchema } from "@/lib/criteria/schema";
import { REVIEW_KEY, reviewState } from "@/lib/records/review";
import { missingProfileFields } from "@/lib/records/status";
import { attentionItems } from "@/lib/records/attention";
import type { EvidenceItem, EvidenceRow } from "@/lib/types";
import { InputsEditor } from "./InputsEditor";
import { TableEditor } from "./TableEditor";
import { ReferenceLibrary } from "./ReferenceLibrary";
import { LogosPanel } from "./LogosPanel";
import { RecordRowsEditor } from "./RecordRowsEditor";
import { decisionFromReading, letterFromReading } from "@/components/ProfileStep";

type Tone = "done" | "needs" | "optional" | "empty";

const TONE: Record<Tone, { label: string; className: string }> = {
  done: { label: "Done", className: "bg-emerald-50 text-emerald-800" },
  needs: { label: "Needs input", className: "bg-amber-50 text-amber-900" },
  optional: { label: "Optional", className: "bg-stone-100 text-ink-faint" },
  empty: { label: "Not started", className: "bg-stone-100 text-ink-faint" },
};

const OPEN_KEY = "elpis.record.open";

function readOpen(): string[] {
  try {
    return JSON.parse(window.localStorage.getItem(OPEN_KEY) ?? "[]") as string[];
  } catch {
    return [];
  }
}

/** One closed-by-default part of the record: title, one-line summary, status. */
function Part({
  id,
  title,
  summary,
  tone,
  open,
  onToggle,
  children,
}: {
  id: string;
  title: string;
  summary: string;
  tone: Tone;
  open: boolean;
  onToggle: (id: string) => void;
  children: React.ReactNode;
}) {
  return (
    <section id={id} className="card scroll-mt-24 overflow-hidden p-0">
      <button
        type="button"
        onClick={() => onToggle(id)}
        aria-expanded={open}
        className="flex w-full items-center justify-between gap-4 px-5 py-4 text-left transition-colors hover:bg-paper/60"
      >
        <span className="min-w-0">
          <span className="block font-medium text-ink">{title}</span>
          <span className="mt-0.5 block truncate text-[13px] text-ink-faint">{summary}</span>
        </span>
        <span className="flex shrink-0 items-center gap-3">
          <span className={`badge ${TONE[tone].className}`}>{TONE[tone].label}</span>
          <span className={`text-ink-faint transition-transform ${open ? "rotate-90" : ""}`} aria-hidden>
            ›
          </span>
        </span>
      </button>
      {open ? <div className="space-y-3 border-t border-[color:var(--hairline)] px-5 py-5">{children}</div> : null}
    </section>
  );
}

/**
 * "Your record": what setup collected, and the shared material the section
 * agents fill in. Every part starts closed with a one-line summary and status;
 * open one to check or change it.
 */
export function RecordWorkspace({ petitionId }: { petitionId: string }) {
  const { t } = useI18n();
  const records = getCriterion("records")!;
  const [evidence, setEvidence] = useState<EvidenceItem[]>([]);
  const [rows, setRows] = useState<EvidenceRow[]>([]);
  const [all, setAll] = useState<Record<string, Record<string, string>> | null>(null);
  const [open, setOpen] = useState<string[]>([]);

  const load = useCallback(async () => {
    const [ev, rw, inputs] = await Promise.all([api.listEvidence(petitionId), api.listRows(petitionId), api.getInputs(petitionId)]);
    setEvidence(ev);
    setRows(rw);
    setAll(inputs);
  }, [petitionId]);

  useEffect(() => {
    void load();
    // A link to "#publications" opens that part.
    const hash = window.location.hash.replace("#", "");
    setOpen([...new Set([...readOpen(), ...(hash ? [hash] : [])])]);
  }, [load]);

  const toggle = (id: string) =>
    setOpen((current) => {
      const next = current.includes(id) ? current.filter((entry) => entry !== id) : [...current, id];

      try {
        window.localStorage.setItem(OPEN_KEY, JSON.stringify(next));
      } catch {
        // Remembering open parts is a convenience only.
      }

      return next;
    });

  if (!all) {
    return <p className="text-sm text-ink-faint">{t("common.loading")}</p>;
  }

  const inputs = all.records ?? {};
  const of = (key: string) => rows.filter((row) => row.tableKey === key);
  const publications = of("publications");
  const base = `/petitions/${petitionId}`;
  const attention = attentionItems({ base, rows, inputs: all, evidence, label: t });
  const missing = missingProfileFields(inputs);
  const plural = (count: number, one: string, many = `${one}s`) => `${count} ${count === 1 ? one : many}`;

  const intakeTone = (key: string): { tone: Tone; note: string } => {
    const tableRows = of(key);
    const state = reviewState(all[REVIEW_KEY], key, tableRows).state;

    if (state === "empty") return { tone: "empty", note: "" };
    if (state === "confirmed") return { tone: "done", note: "confirmed" };
    if (state === "needs_input") return { tone: "needs", note: "blank cells to fill" };

    return { tone: "needs", note: state === "changed" ? "changed since you confirmed it" : "not confirmed yet" };
  };

  const table = (schema: TableSchema, criterionKey: string) => (
    <TableEditor
      petitionId={petitionId}
      criterionKey={criterionKey}
      table={schema}
      rows={of(schema.key)}
      evidence={evidence}
      publications={publications}
      onChanged={() => void load()}
      onEvidenceUploaded={() => void load()}
    />
  );

  const shared = (key: string) => records.tables.find((entry) => entry.key === key)!;
  const pubs = intakeTone("publications");
  const pres = intakeTone("presentations");
  const revs = intakeTone("manuscript_reviews");
  const pdfMissing = publications.filter((row) => row.evidenceItemIds.length === 0).length;
  const reviewPdfMissing = of("manuscript_reviews").filter((row) => !(row.values.completion_pdf ?? "").trim() && row.evidenceItemIds.length === 0).length;
  const profileInputs = PROFILE_INPUTS.filter((field) => !["prior_decision", "prior_officer_id", "has_recommendation_letters"].includes(field.id));

  return (
    <div className="space-y-8 pb-16">
      <header>
        <p className="eyebrow">{t("record.eyebrow")}</p>
        <h1 className="mt-2 font-serif text-4xl tracking-tight text-ink">{t("criteria.records.title")}</h1>
        <p className="mt-2 max-w-2xl text-sm text-ink-soft">
          Everything your petition is built from. Open a part to check or change it. To go through the setup steps again, use Edit setup.
        </p>
        <div className="mt-4 flex flex-wrap gap-3">
          <Link href={`${base}/intake?step=profile`} className="btn-secondary">
            Edit setup
          </Link>
        </div>
      </header>

      {attention.length > 0 ? (
        <div className="card p-0">
          <p className="px-5 pt-4 text-sm font-medium text-ink">Needs your attention ({attention.length})</p>
          <ul className="mt-2 divide-y divide-[color:var(--hairline)] border-t border-[color:var(--hairline)]">
            {attention.map((item) => (
              <li key={item.key} className="flex items-center justify-between gap-4 px-5 py-3 text-sm">
                <span className="text-ink-soft">{item.text}</span>
                <Link href={item.href} className="shrink-0 text-[13px] font-medium text-brand-700 hover:underline">
                  {item.action} →
                </Link>
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      <div className="space-y-3">
        <h2 className="font-mono text-[12px] uppercase tracking-[0.1em] text-ink-faint">From your setup</h2>

        <Part
          id="profile"
          title="About you and your documents"
          summary={missing.length > 0 ? `${plural(missing.length, "required fact")} still empty` : `${inputs.full_name || "Profile"} · CV, employment letter and degree attached`}
          tone={missing.length > 0 ? "needs" : "done"}
          open={open.includes("profile")}
          onToggle={toggle}
        >
          <p className="text-sm text-ink-soft">{t("record.profile.body")}</p>
          <InputsEditor
            key={JSON.stringify(inputs)}
            petitionId={petitionId}
            criterionKey="records"
            fields={profileInputs}
            initial={inputs}
            evidence={evidence}
            onUploaded={() => void load()}
            onSaved={() => {
              void load();
              // The employer feeds the institution profile.
              void api.startPipeline(petitionId).catch(() => undefined);
            }}
          />
        </Part>

        <Part
          id="publications"
          title="Publications"
          summary={
            publications.length === 0
              ? "No papers yet"
              : `${plural(publications.length, "paper")} · ${pubs.note}${pdfMissing > 0 ? ` · ${pdfMissing} without a PDF` : ""}`
          }
          tone={pdfMissing > 0 && pubs.tone === "done" ? "needs" : pubs.tone}
          open={open.includes("publications")}
          onToggle={toggle}
        >
          {table(PUBLICATIONS_TABLE, "authorship")}
          <p className="text-xs text-ink-faint">
            To add papers by PMID, use{" "}
            <Link href={`${base}/intake?step=publications`} className="underline underline-offset-2">
              setup → Publications
            </Link>
            .
          </p>
        </Part>

        <Part
          id="presentations"
          title="Presentations"
          summary={of("presentations").length === 0 ? "None yet (optional)" : `${plural(of("presentations").length, "presentation")} · ${pres.note}`}
          tone={of("presentations").length === 0 ? "optional" : pres.tone}
          open={open.includes("presentations")}
          onToggle={toggle}
        >
          {table(PRESENTATIONS_TABLE, "authorship")}
        </Part>

        <Part
          id="reviews"
          title="Manuscript reviews"
          summary={
            of("manuscript_reviews").length === 0
              ? "None yet"
              : `${plural(of("manuscript_reviews").length, "review")} · ${revs.note}${reviewPdfMissing > 0 ? ` · ${reviewPdfMissing} missing the completion PDF` : ""}`
          }
          tone={reviewPdfMissing > 0 ? "needs" : revs.tone}
          open={open.includes("reviews")}
          onToggle={toggle}
        >
          {table(REVIEWS_TABLE, "judging")}
        </Part>

        <Part
          id="letters"
          title="Recommendation letters"
          summary={of("recommendation_letters").length > 0 ? plural(of("recommendation_letters").length, "letter") : "None uploaded yet (strongly recommended)"}
          tone={of("recommendation_letters").some((row) => row.evidenceItemIds.length > 0) ? "done" : "needs"}
          open={open.includes("letters")}
          onToggle={toggle}
        >
          <RecordRowsEditor
            petitionId={petitionId}
            criterionKey="records"
            table={RECOMMENDATION_LETTERS_TABLE}
            initialRows={of("recommendation_letters")}
            evidence={evidence}
            onEvidence={() => void load()}
            onRowsChange={() => void load()}
            expectedKind="recommendation_letter"
            fromReading={letterFromReading}
            itemLabel="Letter"
            addLabel="Add a letter"
          />
        </Part>

        <Part
          id="decisions"
          title="Previous USCIS decisions"
          summary={
            of("prior_petitions").length > 0
              ? `${plural(of("prior_petitions").length, "decision")}${of("prior_findings").length > 0 ? ` · ${plural(of("prior_findings").length, "finding")} quoted` : ""}`
              : "None (optional)"
          }
          tone={of("prior_petitions").length > 0 ? "done" : "optional"}
          open={open.includes("decisions")}
          onToggle={toggle}
        >
          <RecordRowsEditor
            petitionId={petitionId}
            criterionKey="records"
            table={PRIOR_PETITIONS_TABLE}
            initialRows={of("prior_petitions")}
            evidence={evidence}
            onEvidence={() => void load()}
            onRowsChange={() => {
              void load();
              void runJobToEnd(petitionId, "decisions").then(() => load());
            }}
            expectedKind="uscis_decision"
            fromReading={decisionFromReading}
            itemLabel="Decision"
            addLabel="Add a previous decision"
          />
          {of("prior_petitions").length > 0 ? (
            <div className="pt-2">
              <p className="mb-2 text-sm text-ink-soft">Findings the officer made that your letter can quote:</p>
              {table(shared("prior_findings"), "records")}
            </div>
          ) : null}
        </Part>
      </div>

      <div className="space-y-3">
        <h2 className="font-mono text-[12px] uppercase tracking-[0.1em] text-ink-faint">Shared by your sections</h2>
        <p className="-mt-1 text-sm text-ink-soft">
          Filled in mostly by Elpis and the section agents (you also see them inside the agents that use them). Open one only if you want to
          check it.
        </p>

        <Part
          id="journals"
          title={t("record.journals.title")}
          summary={`${plural(of("journal_profiles").length, "journal")} · ${plural(of("publisher_profiles").length, "publisher")}`}
          tone={of("journal_profiles").length > 0 ? "done" : "empty"}
          open={open.includes("journals")}
          onToggle={toggle}
        >
          <p className="text-sm text-ink-soft">{t("record.journals.body")}</p>
          {table(shared("journal_profiles"), "records")}
          {table(shared("publisher_profiles"), "records")}
        </Part>

        <Part
          id="institutions"
          title={t("record.institutions.title")}
          summary={plural(of("institutions").length, "institution")}
          tone={of("institutions").length > 0 ? "done" : "empty"}
          open={open.includes("institutions")}
          onToggle={toggle}
        >
          <p className="text-sm text-ink-soft">{t("record.institutions.body")}</p>
          {table(shared("institutions"), "records")}
        </Part>

        <Part
          id="quotes"
          title={t("record.quotes.title")}
          summary={plural(of("quotes").length, "quotation")}
          tone={of("quotes").length > 0 ? "done" : "optional"}
          open={open.includes("quotes")}
          onToggle={toggle}
        >
          <p className="text-sm text-ink-soft">{t("record.quotes.body")}</p>
          {table(shared("quotes"), "records")}
        </Part>

        <Part
          id="news"
          title="News coverage"
          summary={plural(of("media_coverage").length, "article")}
          tone={of("media_coverage").length > 0 ? "done" : "optional"}
          open={open.includes("news")}
          onToggle={toggle}
        >
          <NewsCoveragePanel petitionId={petitionId} rows={rows} onChanged={() => void load()} />
        </Part>

        <Part
          id="logos"
          title={t("record.logos.title")}
          summary="Logos shown beside the letter's headings"
          tone="optional"
          open={open.includes("logos")}
          onToggle={toggle}
        >
          <p className="text-sm text-ink-soft">{t("record.logos.body")}</p>
          <LogosPanel petitionId={petitionId} rows={rows} onChanged={() => void load()} />
        </Part>

        <Part
          id="figures"
          title={t("record.figures.title")}
          summary={plural(of("figures").length, "figure")}
          tone={of("figures").length > 0 ? "done" : "optional"}
          open={open.includes("figures")}
          onToggle={toggle}
        >
          <p className="text-sm text-ink-soft">{t("record.figures.body")}</p>
          {table(shared("figures"), "records")}
        </Part>

        <Part
          id="references"
          title={t("record.references.title")}
          summary="Standard documents most petitions cite"
          tone="optional"
          open={open.includes("references")}
          onToggle={toggle}
        >
          <p className="text-sm text-ink-soft">{t("record.references.body")}</p>
          <ReferenceLibrary petitionId={petitionId} evidence={evidence} onChanged={() => void load()} />
        </Part>
      </div>
    </div>
  );
}
