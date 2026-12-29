"use client";

import { useState } from "react";
import { api, ApiError } from "@/lib/api/client";
import type { EvidenceItem, EvidenceRow } from "@/lib/types";
import { EvidenceSlot } from "./FieldInput";
import { InfoTip } from "@/components/InfoTip";
import { openEvidence } from "@/components/evidence/open";
import { useAgentJob } from "@/components/agents/useAgentJob";
import type { AgentJob } from "@/lib/research/job-types";
import { useI18n } from "@/lib/i18n/context";

const STATUS: Record<string, { label: string; className: string }> = {
  verified: { label: "Verified in PDF", className: "bg-emerald-50 text-emerald-800" },
  unreadable: { label: "Check by eye", className: "bg-amber-50 text-amber-800" },
  not_found: { label: "Not found in PDF", className: "bg-red-50 text-red-700" },
  pending: { label: "Not checked", className: "bg-slate-100 text-ink-faint" },
};

/**
 * Quotations of one kind about a set of subjects (e.g. each published journal's
 * "accepts only original work" policy). Saves into the shared quotation
 * registry, where each quote is checked against its PDF.
 */
/** What each research job does, in one line. */
const AUTO_TEXT: Partial<Record<AgentJob, string>> = {
  journals: "Elpis finds each journal's own About page, files it as an exhibit, and quotes it word for word. Nothing to type.",
  conferences: "Elpis finds each conference's call for abstracts or submission guidelines, files it as an exhibit, and quotes it word for word. Nothing to type.",
  reviewers: "Elpis finds each journal's or publisher's reviewer-selection page, files it as an exhibit, and quotes it word for word. Nothing to type.",
};

export function QuotePanel({
  petitionId,
  title,
  hint,
  subjectType,
  kind,
  subjects,
  rows,
  evidence,
  onChanged,
  autoJob,
}: {
  petitionId: string;
  title: string;
  hint: string;
  subjectType: string;
  kind: string;
  /** key = normalized subject key (as stored in subject_key). */
  subjects: { key: string; name: string }[];
  rows: EvidenceRow[];
  evidence: EvidenceItem[];
  onChanged: () => void;
  /** Elpis finds these quotations itself (e.g. from each journal's About page). */
  autoJob?: AgentJob;
}) {
  const { t } = useI18n();
  const job = useAgentJob(petitionId, autoJob ?? "journals", onChanged);

  if (subjects.length === 0) {
    return null;
  }

  return (
    <div className="card space-y-4 p-4">
      <div>
        <h4 className="flex items-center gap-1.5 font-medium text-ink">
          {title}
          <InfoTip text={t(`help.quotes.${subjectType}.${kind}`)} />
        </h4>
        <p className="text-xs text-ink-faint">{hint}</p>
        {autoJob ? (
          <div className="mt-2 flex flex-wrap items-center gap-3 rounded-lg bg-sky-50/70 px-3 py-2 text-xs text-sky-900">
            <span className="flex-1">
              {job.running
                ? job.status?.message ?? "Elpis is researching…"
                : job.status?.state === "needs_claude"
                  ? job.status.message
                  : AUTO_TEXT[autoJob] ?? AUTO_TEXT.journals}
            </span>
            <button type="button" className="btn-secondary px-3 py-1 text-xs" disabled={job.running} onClick={() => void job.run()}>
              {job.running ? "Searching…" : job.status ? "Find again" : "Find now"}
            </button>
          </div>
        ) : null}
        {job.error ? <p className="mt-1 text-xs text-red-600">{job.error}</p> : null}
      </div>
      {subjects.map((subject) => (
        <SubjectQuotes
          key={subject.key}
          petitionId={petitionId}
          subjectType={subjectType}
          kind={kind}
          subject={subject}
          quotes={rows.filter(
            (row) =>
              row.tableKey === "quotes" &&
              row.values.subject_type === subjectType &&
              row.values.subject_key === subject.key &&
              row.values.kind === kind,
          )}
          evidence={evidence}
          onChanged={onChanged}
          auto={Boolean(autoJob)}
          searching={job.running}
          searched={Boolean(job.status?.finished.includes(subject.key))}
        />
      ))}
    </div>
  );
}

function SubjectQuotes({
  petitionId,
  subjectType,
  kind,
  subject,
  quotes,
  evidence,
  onChanged,
  auto = false,
  searching = false,
  searched = false,
}: {
  petitionId: string;
  subjectType: string;
  kind: string;
  subject: { key: string; name: string };
  quotes: EvidenceRow[];
  evidence: EvidenceItem[];
  onChanged: () => void;
  auto?: boolean;
  searching?: boolean;
  /** Elpis has already looked for this subject. */
  searched?: boolean;
}) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const [quote, setQuote] = useState("");
  const [emphasis, setEmphasis] = useState("");
  const [source, setSource] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const save = async () => {
    setError(null);

    if (!quote.trim() || !source) {
      setError("Paste the quotation and choose the PDF it comes from.");

      return;
    }

    setBusy(true);

    try {
      const saved = await api.upsertRow(petitionId, {
        criterionKey: "records",
        tableKey: "quotes",
        values: {
          subject_type: subjectType,
          subject: subject.name,
          kind,
          quote: quote.trim(),
          emphasis: emphasis.trim(),
          source_evidence: source,
        },
        evidenceItemIds: [],
      });

      if (saved.values.verification === "not_found") {
        setError(saved.values.verification_note || "Not found in the PDF.");
      } else {
        setQuote("");
        setEmphasis("");
        setOpen(false);
      }

      onChanged();
    } catch (err) {
      setError(err instanceof ApiError ? err.code : "Could not save.");
    } finally {
      setBusy(false);
    }
  };

  const remove = async (rowId: string) => {
    await api.deleteRow(petitionId, rowId);
    onChanged();
  };

  return (
    <div className="space-y-2 rounded-lg border border-stone-200 p-3 text-sm">
      <div className="flex items-center justify-between gap-2">
        <p className="flex items-center gap-1.5 font-medium text-ink">
          {subject.name}
          <InfoTip text={`${subject.name}: ${t("help.quotes.subject")}`} />
        </p>
        {quotes.length === 0 ? (
          <span className="badge bg-stone-100 text-ink-faint">{auto ? (searching ? "Searching…" : searched ? "Not found on the journal's site" : "Not searched yet") : "No quotation yet"}</span>
        ) : null}
      </div>
      {quotes.map((row) => {
        const status = STATUS[row.values.verification ?? "pending"] ?? STATUS.pending!;

        return (
          <div key={row.id} className="flex items-start justify-between gap-2 rounded-md bg-slate-50 p-2">
            <p className="text-ink-soft">
              “{row.values.quote}”{" "}
              <span className={`badge ml-1 ${status.className}`} title={row.values.verification_note || undefined}>
                {status.label}
              </span>
              {row.values.source === "elpis" ? <span className="badge ml-1 bg-sky-50 text-sky-800">Found by Elpis</span> : null}
            </p>
            <span className="flex shrink-0 items-center gap-2 text-xs">
              {row.values.source_evidence ? (
                <button type="button" className="text-brand-700 hover:underline" onClick={() => void openEvidence(petitionId, row.values.source_evidence!)}>
                  Open page
                </button>
              ) : null}
              <button type="button" className="text-ink-faint hover:text-red-600" onClick={() => void remove(row.id)}>
                Remove
              </button>
            </span>
          </div>
        );
      })}
      {open ? (
        <div className="space-y-2 rounded-md bg-slate-50 p-2">
          <textarea
            className="input min-h-[72px]"
            placeholder="Paste the passage exactly as it appears in the PDF. Mark left-out words with …"
            value={quote}
            onChange={(e) => setQuote(e.target.value)}
          />
          <input
            className="input"
            placeholder="Words to emphasize (optional), separated by |"
            value={emphasis}
            onChange={(e) => setEmphasis(e.target.value)}
          />
          <EvidenceSlot
            id={`quote-src-${subject.key}`}
            petitionId={petitionId}
            evidence={evidence}
            value={source}
            onChange={setSource}
            tags={["records", `quote:${kind}`]}
            onUploaded={() => onChanged()}
          />
          {error ? <p className="text-xs text-red-600">{error}</p> : null}
          <div className="flex gap-2">
            <button type="button" className="btn-secondary px-3 py-1.5 text-xs" onClick={() => void save()} disabled={busy}>
              {busy ? "Checking against the PDF…" : "Save quotation"}
            </button>
            <button type="button" className="btn-ghost px-3 py-1.5 text-xs" onClick={() => setOpen(false)}>
              Cancel
            </button>
          </div>
        </div>
      ) : (
        <button type="button" className="text-xs text-brand-700 hover:underline" onClick={() => setOpen(true)}>
          {auto ? (quotes.length === 0 ? "Add your own instead" : "+ Add another") : "+ Add a quotation"}
        </button>
      )}
    </div>
  );
}
