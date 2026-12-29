"use client";

import { useState } from "react";
import { api } from "@/lib/api/client";
import { normalizeJournalName } from "@/lib/research/journals";
import type { EvidenceItem, EvidenceRow } from "@/lib/types";
import { EvidenceCell } from "./EvidenceCell";
import { openEvidence } from "@/components/evidence/open";
import { useAgentJob } from "@/components/agents/useAgentJob";
import { publicationIndex } from "@/lib/pipeline/views";

/**
 * IV.B5: the journals the petitioner REVIEWED for (unique names from the
 * manuscript reviews table, never the journals they published in), with each
 * journal's rejection or acceptance rate and its evidence. Found by Elpis
 * (reviewers job); the user can correct a rate or add their own evidence.
 * The criteria quotes are shown in the panel beside this one.
 */
export function ReviewedJournalsPanel({
  petitionId,
  rows,
  evidence,
  onChanged,
  mode = "reviewed",
}: {
  petitionId: string;
  rows: EvidenceRow[];
  evidence: EvidenceItem[];
  onChanged: () => void;
  /** "published": VI.C very selective journals (the journals you published in). */
  mode?: "reviewed" | "published";
}) {
  const published = mode === "published";
  const job = useAgentJob(petitionId, published ? "rates" : "reviewers", onChanged);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const reviews = published
    ? [...publicationIndex(rows.filter((row) => row.tableKey === "publications")).values()].map((pub) => ({ values: { journal: pub.journal } }))
    : rows.filter((row) => row.tableKey === "manuscript_reviews");
  const journals = new Map<string, { name: string; count: number }>();

  for (const row of reviews) {
    const name = (row.values.journal ?? "").trim();
    const key = normalizeJournalName(name);

    if (!key) continue;

    const current = journals.get(key);
    journals.set(key, { name: current?.name ?? name, count: (current?.count ?? 0) + 1 });
  }

  const profileOf = (key: string) => rows.find((row) => row.tableKey === "journal_profiles" && row.values.journal_key === key);
  const quoteOf = (key: string) =>
    rows.find((row) => row.tableKey === "quotes" && row.values.subject_type === "journal" && row.values.kind === "reviewer_criteria" && row.values.subject_key === key);

  const saveRate = async (key: string, name: string, value: string, fromRejection: boolean) => {
    const profile = profileOf(key);
    const rate = value.trim();

    if (rate && (!Number.isFinite(Number(rate)) || Number(rate) <= 0 || Number(rate) >= 100)) {
      setError("Enter the rate as a percentage between 0 and 100.");
      return;
    }

    setError(null);
    setBusy(key);

    try {
      await api.upsertRow(petitionId, {
        rowId: profile?.id,
        criterionKey: "records",
        tableKey: "journal_profiles",
        values: {
          ...(profile?.values ?? {}),
          journal: profile?.values.journal ?? name,
          // Stored as the acceptance rate; a rejection rate is converted.
          acceptance_rate: rate ? String(fromRejection ? Math.round((100 - Number(rate)) * 10) / 10 : Number(rate)) : "",
          acceptance_from_rejection: rate && fromRejection ? "yes" : "",
        },
        evidenceItemIds: profile?.evidenceItemIds ?? [],
      });
      onChanged();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not save the rate.");
    } finally {
      setBusy(null);
    }
  };

  const ensureProfile = async (key: string, name: string) => {
    setBusy(key);

    try {
      await api.upsertRow(petitionId, { criterionKey: "records", tableKey: "journal_profiles", values: { journal: name }, evidenceItemIds: [] });
      onChanged();
    } finally {
      setBusy(null);
    }
  };

  if (journals.size === 0) {
    return (
      <div className="card p-4 text-sm text-ink-soft">
        {published
          ? "Add your publications (Setup) and Elpis will find each journal's acceptance rate."
          : "Add the journals you reviewed for (Setup → Manuscript reviews) and Elpis will find how each selects its reviewers."}
      </div>
    );
  }

  return (
    <div className="card space-y-3 p-4">
      <div>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <h4 className="font-medium text-ink">{published ? "Acceptance rates of the journals you published in" : "Journals you reviewed for"}</h4>
          <button type="button" className="btn-secondary px-3 py-1 text-xs" disabled={job.running} onClick={() => void job.run(true)}>
            {job.running ? "Searching…" : "Search again"}
          </button>
        </div>
        <p className="text-xs text-ink-faint">
          {published
            ? "Elpis finds each journal's acceptance or rejection rate on its own website and files the page as evidence. Journals accepting 50% or less are presented as very selective. Correct a rate or add your own PDF only if needed."
            : "Only the journals in your manuscript reviews. Elpis finds each one's rejection or acceptance rate on its own website and files the page as evidence; you can correct it or add your own PDF."}
        </p>
        {job.running || job.status?.state === "needs_claude" ? <p className="mt-2 rounded-lg bg-sky-50/70 px-3 py-2 text-xs text-sky-900">{job.status?.message}</p> : null}
      </div>
      {error ? <p className="text-xs text-red-600">{error}</p> : null}
      <div className="overflow-x-auto rounded-lg ring-1 ring-stone-200">
        <table className="w-full border-collapse text-sm">
          <thead>
            <tr className="bg-stone-50 text-left text-xs text-ink-faint">
              <th className="px-3 py-2">Journal</th>
              <th className="px-3 py-2">{published ? "Papers" : "Reviews"}</th>
              {published ? null : <th className="px-3 py-2">Reviewer criteria</th>}
              <th className="px-3 py-2">Rejection rate</th>
              <th className="px-3 py-2">Rate evidence</th>
            </tr>
          </thead>
          <tbody>
            {[...journals.entries()].map(([key, journal]) => {
              const profile = profileOf(key);
              const quote = quoteOf(key);
              const acceptance = (profile?.values.acceptance_rate ?? "").trim();
              const rejection = acceptance ? String(Math.round((100 - Number(acceptance)) * 10) / 10) : "";

              return (
                <tr key={key} className="border-t border-stone-100 align-top">
                  <td className="px-3 py-2 font-medium text-ink">{journal.name}</td>
                  <td className="px-3 py-2">{journal.count}</td>
                  {published ? null : (
                  <td className="max-w-[18rem] px-3 py-2 text-xs">
                    {quote ? (
                      <>
                        <p className="line-clamp-3 italic text-ink-soft" title={quote.values.quote}>
                          “{quote.values.quote}”
                        </p>
                        <p className="mt-1 flex gap-2">
                          {quote.values.verification === "verified" ? <span className="text-emerald-700">✓ checked on the page</span> : <span className="text-amber-700">not confirmed yet</span>}
                          {quote.values.source_evidence ? (
                            <button type="button" className="text-brand-700 underline" onClick={() => void openEvidence(petitionId, quote.values.source_evidence!)}>
                              Page
                            </button>
                          ) : null}
                        </p>
                      </>
                    ) : (
                      <span className="text-ink-faint">Not found yet</span>
                    )}
                  </td>
                  )}
                  <td className="px-3 py-2">
                    <form
                      className="flex items-center gap-1"
                      onSubmit={(event) => {
                        event.preventDefault();
                        const form = new FormData(event.currentTarget);
                        void saveRate(key, journal.name, String(form.get("rate") ?? ""), true);
                      }}
                    >
                      <input
                        name="rate"
                        defaultValue={rejection}
                        key={rejection}
                        inputMode="decimal"
                        aria-label={`Rejection rate of ${journal.name} (%)`}
                        className="input w-20 px-2 py-1 text-sm"
                        placeholder="—"
                      />
                      <span className="text-xs text-ink-faint">%</span>
                      <button type="submit" className="btn-secondary px-2 py-1 text-xs" disabled={busy === key}>
                        Save
                      </button>
                    </form>
                    {profile?.values.acceptance_rate && profile.values.acceptance_from_rejection !== "yes" ? (
                      <p className="mt-1 text-[11px] text-ink-faint">The journal states an acceptance rate of {profile.values.acceptance_rate}%.</p>
                    ) : null}
                  </td>
                  <td className="px-3 py-2">
                    {profile ? (
                      <EvidenceCell
                        petitionId={petitionId}
                        row={profile}
                        field="acceptance_evidence"
                        expectedKind={null}
                        evidenceTags={["major_significance", "reviewers:rate"]}
                        evidence={evidence}
                        onRowChange={() => onChanged()}
                        chooserTitle={`Evidence of ${journal.name}'s rejection rate`}
                      />
                    ) : (
                      <button type="button" className="btn-secondary px-2 py-1 text-xs" disabled={busy === key} onClick={() => void ensureProfile(key, journal.name)}>
                        Add evidence
                      </button>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
