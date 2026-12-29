"use client";

import { normalizeJournalName } from "@/lib/research/journals";
import type { EvidenceRow } from "@/lib/types";
import { openEvidence } from "@/components/evidence/open";
import { useAgentJob } from "@/components/agents/useAgentJob";

/**
 * V.B sustained invitations to review, built from the manuscript reviews
 * table (results only): reviews per journal and year, each journal's
 * publisher, and the quotations Elpis found on the journal's own pages
 * (reviewer-selection criteria, review by experts).
 */
export function SustainedReviewsPanel({ petitionId, rows, onChanged }: { petitionId: string; rows: EvidenceRow[]; onChanged: () => void }) {
  const job = useAgentJob(petitionId, "reviewers", onChanged);
  const reviews = rows.filter((row) => row.tableKey === "manuscript_reviews" && /^\d{4}$/.test(row.values.year?.trim() ?? ""));
  const years = [...new Set(reviews.map((row) => row.values.year!.trim()))].sort();
  const journals = new Map<string, { name: string; byYear: Record<string, number>; total: number }>();

  for (const row of reviews) {
    const key = normalizeJournalName(row.values.journal ?? "");

    if (!key) continue;

    const entry = journals.get(key) ?? { name: row.values.journal!.trim(), byYear: {}, total: 0 };
    entry.byYear[row.values.year!.trim()] = (entry.byYear[row.values.year!.trim()] ?? 0) + 1;
    entry.total += 1;
    journals.set(key, entry);
  }

  const publisherOf = (key: string) => rows.find((row) => row.tableKey === "journal_profiles" && row.values.journal_key === key)?.values.publisher?.trim() ?? "";
  const quoteOf = (key: string, kind: string) =>
    rows.find((row) => row.tableKey === "quotes" && row.values.subject_type === "journal" && row.values.subject_key === key && row.values.kind === kind && row.values.verification === "verified");

  return (
    <div className="card space-y-3 p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="max-w-2xl">
          <h4 className="font-medium text-ink">Your review invitations over time</h4>
          <p className="text-xs text-ink-faint">
            Built from your manuscript reviews. For journals that invited you more than once, Elpis quotes the journal&apos;s own pages on how it chooses reviewers and uses experts, with each page filed as an exhibit. Nothing to type.
          </p>
        </div>
        <button type="button" className="btn-secondary px-3 py-1.5 text-xs" disabled={job.running} onClick={() => void job.run()}>
          {job.running ? "Researching…" : "Find quotations"}
        </button>
      </div>
      {job.running || job.status?.state === "needs_claude" ? <p className="rounded-lg bg-sky-50/70 px-3 py-2 text-xs text-sky-900">{job.status?.message}</p> : null}
      {reviews.length < 2 ? (
        <p className="text-sm text-ink-soft">This section needs at least two manuscript reviews (Setup → Manuscript reviews).</p>
      ) : (
        <div className="overflow-x-auto rounded-lg ring-1 ring-stone-200">
          <table className="w-full border-collapse text-sm">
            <thead>
              <tr className="bg-stone-50 text-left text-xs text-ink-faint">
                <th className="px-3 py-2">Journal</th>
                <th className="px-3 py-2">Publisher</th>
                {years.map((year) => (
                  <th key={year} className="px-2 py-2 text-center">
                    {year}
                  </th>
                ))}
                <th className="px-3 py-2">Total</th>
                <th className="px-3 py-2">Quotations</th>
              </tr>
            </thead>
            <tbody>
              {[...journals.entries()].map(([key, entry]) => {
                const criteria = quoteOf(key, "reviewer_criteria");
                const expert = quoteOf(key, "expert_review");

                return (
                  <tr key={key} className="border-t border-stone-100 align-top">
                    <td className="px-3 py-2 font-medium text-ink">{entry.name}</td>
                    <td className="px-3 py-2 text-ink-soft">{publisherOf(key) || "—"}</td>
                    {years.map((year) => (
                      <td key={year} className="px-2 py-2 text-center">
                        {entry.byYear[year] ?? ""}
                      </td>
                    ))}
                    <td className="px-3 py-2 font-medium">{entry.total}</td>
                    <td className="max-w-[20rem] space-y-1 px-3 py-2 text-xs">
                      {[criteria, expert].filter(Boolean).map((quote) => (
                        <p key={quote!.id} className="text-ink-soft">
                          <span className="italic line-clamp-2" title={quote!.values.quote}>
                            “{quote!.values.quote}”
                          </span>{" "}
                          {quote!.values.source_evidence ? (
                            <button type="button" className="text-brand-700 underline" onClick={() => void openEvidence(petitionId, quote!.values.source_evidence!)}>
                              Page
                            </button>
                          ) : null}
                        </p>
                      ))}
                      {!criteria && !expert ? <span className="text-ink-faint">{entry.total >= 2 ? "Not found yet" : "Invited once (not an example)"}</span> : null}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
