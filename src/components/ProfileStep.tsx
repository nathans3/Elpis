"use client";

import React, { useEffect, useRef, useState } from "react";
import { useI18n } from "@/lib/i18n/context";
import { api, ApiError } from "@/lib/api/client";
import { saveCvPositions } from "@/lib/records/positions";
import { PROFILE_INPUTS } from "@/lib/criteria/registry";
import { PRIOR_PETITIONS_TABLE, RECOMMENDATION_LETTERS_TABLE } from "@/lib/criteria/tables";
import type { DocCheck } from "@/lib/documents/kinds";
import type { DocFields, DocReading } from "@/lib/documents/read";
import type { EvidenceItem, EvidenceRow } from "@/lib/types";
import { FieldInput } from "@/components/workspace/FieldInput";
import { RecordRowsEditor } from "@/components/workspace/RecordRowsEditor";
import { DocCheckNote } from "@/components/DocCheckNote";
import { ReadingModeNote } from "@/components/ReadingModeNote";
import { EvidenceChooser } from "@/components/evidence/EvidenceChooser";
import { runJobToEnd } from "@/lib/api/agents";
import { BuildsLine } from "@/components/intake/BuildsLine";

/** The groups of "About you", shared with Your record. */
export const PROFILE_GROUPS: { key: string; titleKey: string; hintKey?: string; ids: string[] }[] = [
  { key: "about", titleKey: "profile.group.about", ids: ["full_name", "address_line1", "address_line2", "phone", "email", "field_of_expertise"] },
  { key: "employment", titleKey: "profile.group.employment", ids: ["employer", "job_title", "employment_letter_title", "employment_letter"] },
  { key: "degree", titleKey: "profile.group.degree", ids: ["degree", "degree_field", "degree_university", "degree_country", "degree_certificate"] },
  { key: "letter", titleKey: "profile.group.letter", ids: ["letter_date", "uscis_address"] },
];

/** CV facts Elpis may fill into "About you" (only fields still empty). */
const CV_FIELDS = [
  "full_name",
  "address_line1",
  "address_line2",
  "phone",
  "email",
  "field_of_expertise",
  "employer",
  "job_title",
  "degree",
  "degree_field",
  "degree_university",
  "degree_country",
];

export const letterFromReading = (reading: DocReading): Record<string, string> => ({
  writer_name: reading.fields.writer.name,
  writer_title: reading.fields.writer.title,
  writer_institution: reading.fields.writer.institution,
});

/** Recommendation letter writers listed under References on the CV, as draft letters. */
export const lettersFromCv = (fields: DocFields): Record<string, string>[] =>
  fields.references.map((person) => ({ writer_name: person.name, writer_title: person.title, writer_institution: person.institution }));

/** What an employment letter fills in "About you" (only fields still empty). */
const EMPLOYMENT_FIELDS: [string, (reading: DocReading) => string][] = [
  ["employer", (reading) => reading.fields.employment.employer || reading.fields.profile.employer || ""],
  ["job_title", (reading) => reading.fields.employment.job_title || reading.fields.profile.job_title || ""],
  ["employment_letter_title", (reading) => reading.fields.employment.letter_title],
];

export const decisionFromReading = (reading: DocReading): Record<string, string> => ({
  officer_id: reading.fields.decision.officer_id,
  receipt_number: reading.fields.decision.receipt_number,
  decision_date: /^\d{4}-\d{2}-\d{2}$/.test(reading.fields.decision.decision_date) ? reading.fields.decision.decision_date : "",
  outcome: reading.fields.decision.outcome,
});

/** Onboarding step 1: start from the CV, then the facts and documents the cover letter needs. */
export function ProfileStep({
  petitionId,
  initial,
  initialEvidence,
  initialRows,
  onDone,
  onSaved,
  onCvRead,
}: {
  petitionId: string;
  initial: Record<string, string>;
  initialEvidence: EvidenceItem[];
  /** Saved recommendation letters and previous decisions. */
  initialRows: EvidenceRow[];
  onDone: () => void;
  /** Called with the saved values (so going back shows them). */
  onSaved?: (values: Record<string, string>) => void;
  /** Called with what Elpis read from the CV (PMIDs, presentations, reviews). */
  onCvRead?: (fields: DocFields) => void;
}) {
  const { t } = useI18n();
  const [values, setValues] = useState<Record<string, string>>(initial);
  const [evidence, setEvidence] = useState<EvidenceItem[]>(initialEvidence);
  const [saving, setSaving] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [fromCv, setFromCv] = useState<string[]>([]);
  const [cvBusy, setCvBusy] = useState(false);
  const [cvCheck, setCvCheck] = useState<DocCheck | null>(null);
  const [cvSummary, setCvSummary] = useState<string | null>(null);
  const [cvError, setCvError] = useState<string | null>(null);
  const [recordRows, setRecordRows] = useState(initialRows);
  const [rowsVersion, setRowsVersion] = useState(0);
  const [letterRows, setLetterRows] = useState(() => initialRows.filter((row) => row.tableKey === "recommendation_letters"));
  const [letterSuggestions, setLetterSuggestions] = useState<Record<string, string>[]>([]);
  const [fromLetter, setFromLetter] = useState<string[]>([]);
  const [dragging, setDragging] = useState(false);
  const [cvFromLibrary, setCvFromLibrary] = useState(false);

  // Coming back to this step: show the letters and decisions as saved now.
  useEffect(() => {
    let live = true;

    api
      .listRows(petitionId, "records")
      .then((rows) => {
        if (!live) return;

        const mine = rows.filter((row) => row.tableKey === "recommendation_letters" || row.tableKey === "prior_petitions");
        setRecordRows(mine);
        setLetterRows(mine.filter((row) => row.tableKey === "recommendation_letters"));
        setRowsVersion((version) => version + 1);
      })
      .catch(() => undefined);

    return () => {
      live = false;
    };
  }, [petitionId]);
  const cvInput = useRef<HTMLInputElement>(null);
  const latest = useRef(values);
  latest.current = values;
  // Autosave: leaving and coming back keeps everything typed or read from the CV.
  const firstRender = useRef(true);
  useEffect(() => {
    if (firstRender.current) {
      firstRender.current = false;
      return;
    }

    const timer = setTimeout(() => {
      const next = { ...values, has_recommendation_letters: letterRows.length > 0 ? "yes" : "" };
      void api
        .saveInputs(petitionId, "records", next)
        .then(() => onSavedRef.current?.(next))
        .catch(() => undefined);
    }, 800);

    return () => clearTimeout(timer);
  }, [petitionId, values, letterRows.length]);
  const onSavedRef = useRef(onSaved);
  onSavedRef.current = onSaved;

  const byId = new Map(PROFILE_INPUTS.map((field) => [field.id, field]));
  const missing = PROFILE_INPUTS.filter((field) => field.required && !(values[field.id] ?? "").trim());
  const cvItem = evidence.find((item) => item.id === values.cv);

  /** Fill the page from what Elpis read in the CV (only fields still empty). */
  const applyCvReading = (item: EvidenceItem, reading: DocReading) => {
    // Even when the check is unsure (or thinks this is another document),
    // fill what was read: the user sees the warning and checks every value.
    setCvCheck(reading.check);

    // Fill only what is still empty (never overwrite what the user typed).
    const filled: string[] = [];
    const next: Record<string, string> = { ...latest.current, cv: item.id };

    for (const id of CV_FIELDS) {
      const value = reading.fields.profile[id]?.trim();

      if (value && !(next[id] ?? "").trim()) {
        next[id] = value;
        filled.push(id);
      }
    }

    setValues(next);
    setFromCv((current) => [...new Set([...current, ...filled])]);
    onCvRead?.(reading.fields);
    // Every position on the CV goes to the employment history (VI.A).
    void saveCvPositions(petitionId, reading.fields.positions).catch(() => undefined);
    setLetterSuggestions(lettersFromCv(reading.fields));

    const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? "" : "s"}`;
    const parts = [
      filled.length > 0 ? `filled ${plural(filled.length, "field")} below` : "",
      reading.fields.pmids.length > 0 ? `found ${plural(reading.fields.pmids.length, "PMID")} (fetched from PubMed on the Publications step)` : "",
      reading.fields.unfoundPublications.length > 0 ? `${plural(reading.fields.unfoundPublications.length, "paper")} PubMed could not match` : "",
      reading.fields.presentations.length > 0 ? plural(reading.fields.presentations.length, "presentation") : "",
      reading.fields.reviews.length > 0 ? plural(reading.fields.reviews.length, "manuscript review") : "",
      reading.fields.references.length > 0 ? `${plural(reading.fields.references.length, "reference")} as draft recommendation letters` : "",
    ].filter(Boolean);
    setCvSummary(
      parts.length > 0
        ? `From your CV, Elpis ${parts.join(", ")}. Check everything marked “From your CV”.`
        : "Your CV is attached, but Elpis found little it could fill automatically. Please fill in the form below.",
    );
  };

  const readCv = async (file: File) => {
    setCvError(null);
    setCvSummary(null);

    if (file.type !== "application/pdf") {
      setCvError("Please choose your CV as a PDF.");
      return;
    }

    setCvBusy(true);

    try {
      const item = await api.uploadEvidence(petitionId, file, file.name.replace(/\.pdf$/i, ""), ["records", "records:cv"], "cv");
      setEvidence((current) => [...current, item]);
      setValues((current) => ({ ...current, cv: item.id }));
      const reading = item.reading;

      if (!reading) {
        setCvSummary("Your CV is attached. Elpis could not read it, so please fill in the form below.");
        return;
      }

      applyCvReading(item, reading);
    } catch (err) {
      setCvError(err instanceof ApiError ? err.code : "Upload failed.");
    } finally {
      setCvBusy(false);

      if (cvInput.current) cvInput.current.value = "";
    }
  };

  const readEmploymentLetter = (reading: DocReading) => {
    const filled: string[] = [];

    setValues((current) => {
      const next = { ...current };

      for (const [id, read] of EMPLOYMENT_FIELDS) {
        const value = read(reading).trim();

        if (value && !(next[id] ?? "").trim()) {
          next[id] = value;
          filled.push(id);
        }
      }

      return next;
    });
    setFromLetter((current) => [...new Set([...current, ...filled])]);
  };

  const dropHandlers = {
    onDragOver: (event: React.DragEvent) => {
      event.preventDefault();
      setDragging(true);
    },
    onDragLeave: () => setDragging(false),
    onDrop: (event: React.DragEvent) => {
      event.preventDefault();
      setDragging(false);
      const file = event.dataTransfer.files?.[0];

      if (file && !cvBusy) void readCv(file);
    },
  };

  const save = async (skipping = false) => {
    setSaving(true);
    setErrors({});
    setError(null);

    try {
      const next = { ...values, has_recommendation_letters: letterRows.length > 0 ? "yes" : "" };
      await api.saveInputs(petitionId, "records", next);
      onSaved?.(next);
      onDone();
    } catch (err) {
      if (skipping) {
        onDone();
      } else if (err instanceof ApiError && err.message.includes(":")) {
        const fieldErrors: Record<string, string> = {};

        for (const entry of err.message.split(",")) {
          const [code, fieldId] = entry.split(":");

          if (fieldId) {
            fieldErrors[fieldId] = code ?? "invalid";
          }
        }

        setErrors(fieldErrors);
      } else {
        setError(t("errors.save_failed"));
      }
    } finally {
      setSaving(false);
    }
  };

  const fieldBlock = (id: string) => {
    const field = byId.get(id)!;
    const wide = field.type === "textarea" || field.type === "evidence";

    return (
      <div key={id} className={wide ? "sm:col-span-2" : undefined}>
        <label className="label" htmlFor={`profile-${id}`}>
          {t(field.labelKey)}
          {field.required ? <span className="ml-0.5 text-red-500">*</span> : null}
          {fromCv.includes(id) ? <span className="badge ml-2 bg-sky-50 text-sky-800">From your CV</span> : null}
          {fromLetter.includes(id) && !fromCv.includes(id) ? <span className="badge ml-2 bg-sky-50 text-sky-800">From the employment letter</span> : null}
        </label>
        <FieldInput
          id={`profile-${id}`}
          field={field}
          value={values[id] ?? ""}
          onChange={(next) => {
            setValues((current) => ({ ...current, [id]: next }));
            setFromCv((current) => current.filter((entry) => entry !== id));
            setFromLetter((current) => current.filter((entry) => entry !== id));
          }}
          petitionId={petitionId}
          evidence={evidence}
          evidenceTags={field.evidenceTag ? ["records", field.evidenceTag] : ["records"]}
          onEvidenceUploaded={(item) => setEvidence((current) => [...current, item])}
          onDocumentRead={id === "employment_letter" ? readEmploymentLetter : undefined}
        />
        {field.hintKey ? <p className="mt-1 text-xs text-ink-faint">{t(field.hintKey)}</p> : null}
        {errors[id] ? <p className="mt-1 text-xs text-red-600">{t(`errors.${errors[id]}`)}</p> : null}
      </div>
    );
  };

  return (
    <div className="space-y-6">
      {/* Start with the CV: it fills as much of the setup as it can. */}
      <div className="card space-y-3 border-brand-200 p-5 sm:p-6">
        <div>
          <h2 className="font-serif text-2xl text-ink">
            Start with your CV
          </h2>
          <p className="mt-1 text-sm text-ink-soft">
            Upload your CV as a PDF. Elpis reads it and fills in this page, your PMIDs, presentations and manuscript reviews. You check and
            correct everything before it is used.
          </p>
          <BuildsLine source="cv" className="mt-3" />
        </div>
        <input
          ref={cvInput}
          type="file"
          accept="application/pdf"
          className="hidden"
          onChange={(e) => {
            const file = e.target.files?.[0];

            if (file) void readCv(file);
          }}
        />
        <ReadingModeNote />
        {cvItem ? (
          <div
            className={`flex flex-wrap items-center gap-3 rounded-[12px] px-4 py-3 ${dragging ? "bg-brand-50 ring-2 ring-brand-300" : "bg-paper"}`}
            {...dropHandlers}
          >
            <span className="badge bg-brand-50 text-brand-700">PDF</span>
            <span className="min-w-0 flex-1 truncate text-sm text-ink">{cvItem.title}</span>
            <button type="button" className="btn-secondary px-3 py-1.5 text-xs" disabled={cvBusy} onClick={() => cvInput.current?.click()}>
              {cvBusy ? "Reading your CV…" : "Replace and read again"}
            </button>
            {cvBusy ? <p className="w-full text-xs text-ink-faint">Reading every page and looking up each paper on PubMed. This can take a minute or two.</p> : null}
          </div>
        ) : (
          <button
            type="button"
            disabled={cvBusy}
            onClick={() => cvInput.current?.click()}
            className={`flex w-full items-center gap-4 rounded-[12px] border border-dashed px-4 py-5 text-left transition hover:border-brand-500 ${dragging ? "border-brand-500 bg-brand-50" : "border-[color:var(--hairline-strong)] bg-white"}`}
            {...dropHandlers}
          >
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-ink text-white">
              <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor" aria-hidden>
                <path strokeLinecap="round" strokeLinejoin="round" d="M12 16V4m0 0l-4 4m4-4l4 4M4 16v2a2 2 0 002 2h12a2 2 0 002-2v-2" />
              </svg>
            </span>
            <span className="flex-1">
              <span className="block text-sm font-semibold text-ink">{cvBusy ? "Reading every page of your CV…" : "Upload your CV (PDF): drop it here or click"}</span>
              <span className="block text-xs text-ink-faint">
                {cvBusy
                  ? "Elpis reads it carefully and looks up every paper on PubMed. This can take a minute or two."
                  : "Elpis reads every page carefully. Nothing is used until you check it."}
              </span>
            </span>
          </button>
        )}
        <button type="button" className="text-xs font-medium text-brand-700 underline underline-offset-2" onClick={() => setCvFromLibrary(true)} disabled={cvBusy}>
          Or choose a CV already in your Evidence library
        </button>
        <EvidenceChooser
          open={cvFromLibrary}
          onClose={() => setCvFromLibrary(false)}
          petitionId={petitionId}
          title="Your CV (PDF)"
          hint="Elpis reads a newly uploaded CV and fills this page from it."
          expectedKind="cv"
          tags={["records", "records:cv"]}
          onChosen={(item, reading) => {
            setEvidence((current) => (current.some((entry) => entry.id === item.id) ? current : [...current, item]));
            setValues((current) => ({ ...current, cv: item.id }));

            if (reading) void applyCvReading(item, reading);
          }}
        />
        {cvCheck && cvCheck.match !== "yes" ? (
          <DocCheckNote check={cvCheck} onReplace={() => cvInput.current?.click()} onKeep={() => setCvCheck(null)} />
        ) : null}
        {cvSummary ? <p className="rounded-[10px] bg-sky-50 px-3 py-2 text-[13px] text-sky-900 ring-1 ring-sky-100">{cvSummary}</p> : null}
        {cvError ? <p className="text-xs text-red-600">{cvError}</p> : null}
      </div>

      {PROFILE_GROUPS.slice(0, 3).map((group) => (
        <div key={group.key} className="card space-y-4 p-5 sm:p-6">
          <div>
            <h2 className="font-serif text-2xl text-ink">{t(group.titleKey)}</h2>
            {group.hintKey ? <p className="mt-1 text-sm text-ink-soft">{t(group.hintKey)}</p> : null}
          </div>
          <div className="grid gap-4 sm:grid-cols-2">{group.ids.map(fieldBlock)}</div>
        </div>
      ))}

      {/* Recommendation letters: recommended; they can be added later too. */}
      <div id="recommendation-letters" className="card space-y-4 p-5 sm:p-6">
        <div>
          <h2 className="font-serif text-2xl text-ink">
            {t("profile.group.cv")}
          </h2>
          <p className="mt-1 text-sm text-ink-soft">{t("profile.group.cvHint")}</p>
          <BuildsLine source="letters" className="mt-3" />
        </div>
        <RecordRowsEditor
          key={`letters-${rowsVersion}`}
          petitionId={petitionId}
          criterionKey="records"
          table={RECOMMENDATION_LETTERS_TABLE}
          initialRows={letterRows}
          evidence={evidence}
          onEvidence={(item) => setEvidence((current) => [...current, item])}
          onRowsChange={(rows) => {
            setLetterRows(rows);
            // Each signed letter is quoted in the petition (its strongest sentences).
            if (rows.some((row) => row.evidenceItemIds.length > 0)) void runJobToEnd(petitionId, "letters");
          }}
          expectedKind="recommendation_letter"
          fromReading={letterFromReading}
          suggestions={letterSuggestions}
          suggestionLabel="From your CV"
          startWithOne
          itemLabel="Letter"
          addLabel={letterRows.length > 0 ? "Add another letter" : "Add a letter"}
        />
      </div>

      {/* Previous USCIS decisions: as many as there were. */}
      <div className="card space-y-4 p-5 sm:p-6">
        <div>
          <h2 className="font-serif text-2xl text-ink">{t("profile.group.prior")}</h2>
          <p className="mt-1 text-sm text-ink-soft">{t("profile.group.priorHint")}</p>
          <BuildsLine source="decisions" className="mt-3" />
        </div>
        <RecordRowsEditor
          key={`decisions-${rowsVersion}`}
          petitionId={petitionId}
          criterionKey="records"
          table={PRIOR_PETITIONS_TABLE}
          initialRows={recordRows.filter((row) => row.tableKey === "prior_petitions")}
          evidence={evidence}
          onEvidence={(item) => setEvidence((current) => [...current, item])}
          expectedKind="uscis_decision"
          fromReading={decisionFromReading}
          // A new decision is read in full for findings every section can quote.
          onRowsChange={() => void runJobToEnd(petitionId, "decisions")}
          itemLabel="Decision"
          addLabel="Add a previous decision"
        />
      </div>

      {PROFILE_GROUPS.slice(3).map((group) => (
        <div key={group.key} className="card space-y-4 p-5 sm:p-6">
          <h2 className="font-serif text-2xl text-ink">{t(group.titleKey)}</h2>
          <div className="grid gap-4 sm:grid-cols-2">{group.ids.map(fieldBlock)}</div>
        </div>
      ))}

      {error ? <p className="text-sm text-red-600">{error}</p> : null}

      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-stone-200 pt-5">
        <p className="text-xs text-ink-faint">
          {missing.length > 0
            ? `${missing.length} ${missing.length === 1 ? t("profile.stillMissingOne") : t("profile.stillMissing")}`
            : t("profile.complete")}
        </p>
        <div className="flex items-center gap-3">
          <button type="button" className="btn-ghost text-ink-faint" onClick={() => void save(true)} disabled={saving}>
            {t("profile.skip")}
          </button>
          <button type="button" className="btn-primary px-5" onClick={() => void save()} disabled={saving}>
            {saving ? t("common.loading") : `${t("profile.saveContinue")} →`}
          </button>
        </div>
      </div>
    </div>
  );
}
