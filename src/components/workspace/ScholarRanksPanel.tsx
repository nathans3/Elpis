"use client";

import { normalizeJournalName } from "@/lib/research/journals";
import type { EvidenceRow } from "@/lib/types";
import { openEvidence } from "@/components/evidence/open";
import { useAgentJob } from "@/components/agents/useAgentJob";

/**
 * Google Scholar Metrics ranks found by Elpis (results only), for the
 * journals you reviewed for and published in: subcategory, position in its
 * top-20 list, and the printed category page as the exhibit.
 */
export function ScholarRanksPanel({ petitionId, rows, onChanged }: { petitionId: string; rows: EvidenceRow[]; onChanged: () => void }) {
  const job = useAgentJob(petitionId, "scholar", onChanged);
  const reviewed = new Set(rows.filter((row) => row.tableKey === "manuscript_reviews").map((row) => normalizeJournalName(row.values.journal ?? "")));
  const ranked = rows
    .filter((row) => row.tableKey === "journal_rankings" && row.values.gs_rank && row.values.gs_evidence)
    .sort((a, b) => Number(a.values.gs_rank) - Number(b.values.gs_rank));

  return (
    <div className="card space-y-3 p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="max-w-2xl">
          <h4 className="font-medium text-ink">Google Scholar Metrics ranks</h4>
          <p className="text-xs text-ink-faint">
            Elpis finds the Google Scholar Metrics subcategory where each of your journals ranks best (top 20), prints that page and confirms the position on it. Reviewed journals first. Nothing to type.
          </p>
        </div>
        <button type="button" className="btn-secondary px-3 py-1.5 text-xs" disabled={job.running} onClick={() => void job.run(true)}>
          {job.running ? "Searching…" : "Search again"}
        </button>
      </div>
      {job.running || job.status?.state === "needs_claude" ? <p className="rounded-lg bg-sky-50/70 px-3 py-2 text-xs text-sky-900">{job.status?.message}</p> : null}
      {ranked.length === 0 ? (
        <p className="text-sm text-ink-soft">{job.status?.state === "done" ? "None of your journals is in a Google Scholar Metrics top-20 list (or Google blocked the pages); Scimago ranks are used." : "Not searched yet."}</p>
      ) : (
        <div className="overflow-x-auto rounded-lg ring-1 ring-stone-200">
          <table className="w-full border-collapse text-sm">
            <thead>
              <tr className="bg-stone-50 text-left text-xs text-ink-faint">
                <th className="px-3 py-2">Journal</th>
                <th className="px-3 py-2">You</th>
                <th className="px-3 py-2">Subcategory</th>
                <th className="px-3 py-2">Rank</th>
                <th className="px-3 py-2">Evidence</th>
              </tr>
            </thead>
            <tbody>
              {ranked.map((row) => (
                <tr key={row.id} className="border-t border-stone-100">
                  <td className="px-3 py-2 font-medium text-ink">{row.values.journal}</td>
                  <td className="px-3 py-2 text-ink-soft">{reviewed.has(row.values.journal_key ?? "") ? "Reviewed for" : "Published in"}</td>
                  <td className="px-3 py-2">{row.values.gs_category}</td>
                  <td className="px-3 py-2">#{row.values.gs_rank}</td>
                  <td className="px-3 py-2 text-xs">
                    <button type="button" className="text-brand-700 underline" onClick={() => void openEvidence(petitionId, row.values.gs_evidence!)}>
                      Page
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
