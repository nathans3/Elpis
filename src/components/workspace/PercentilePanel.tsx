"use client";

import { publicationIndex } from "@/lib/pipeline/views";
import type { EvidenceRow } from "@/lib/types";
import { openEvidence } from "@/components/evidence/open";
import { useAgentJob } from "@/components/agents/useAgentJob";

/**
 * VI.E citation percentiles (results only): each paper's OpenAlex
 * field- and year-normalized citation percentile, from its PMID, with the
 * dated printout as the exhibit. Papers at or above the 50th percentile are
 * presented in the letter.
 */
export function PercentilePanel({ petitionId, rows, evidenceId, onChanged }: { petitionId: string; rows: EvidenceRow[]; evidenceId?: string; onChanged: () => void }) {
  const job = useAgentJob(petitionId, "citations", onChanged);
  const pubs = [...publicationIndex(rows.filter((row) => row.tableKey === "publications")).values()];
  const percentileOf = (rowId: string) => rows.find((row) => row.tableKey === "publication_metrics" && row.values.pub_row_id === rowId)?.values.beamplot_percentile;

  return (
    <div className="card space-y-3 p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="max-w-2xl">
          <h4 className="font-medium text-ink">Citation percentiles</h4>
          <p className="text-xs text-ink-faint">
            For each paper, OpenAlex compares its citations with papers of the same field and year. Papers at the 50th percentile or above go in the letter. Nothing to type.
          </p>
        </div>
        <button type="button" className="btn-secondary px-3 py-1.5 text-xs" disabled={job.running} onClick={() => void job.run(true)}>
          {job.running ? "Updating…" : "Update"}
        </button>
      </div>
      {pubs.length === 0 ? (
        <p className="text-sm text-ink-soft">Add your publications (with PMIDs) first.</p>
      ) : (
        <div className="overflow-x-auto rounded-lg ring-1 ring-stone-200">
          <table className="w-full border-collapse text-sm">
            <thead>
              <tr className="bg-stone-50 text-left text-xs text-ink-faint">
                <th className="px-3 py-2">No</th>
                <th className="px-3 py-2">Year</th>
                <th className="px-3 py-2">Journal</th>
                <th className="px-3 py-2">Title</th>
                <th className="px-3 py-2">Percentile</th>
              </tr>
            </thead>
            <tbody>
              {pubs.map((pub) => {
                const value = percentileOf(pub.rowId);

                return (
                  <tr key={pub.rowId} className={`border-t border-stone-100 ${value && Number(value) >= 50 ? "" : "text-ink-faint"}`}>
                    <td className="px-3 py-2">{pub.number}</td>
                    <td className="px-3 py-2">{pub.year}</td>
                    <td className="px-3 py-2">{pub.journal}</td>
                    <td className="max-w-[22rem] px-3 py-2">
                      <span className="line-clamp-2" title={pub.title}>
                        {pub.title}
                      </span>
                    </td>
                    <td className="px-3 py-2 font-medium">{value ? `${value}th` : "—"}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      {evidenceId ? (
        <button type="button" className="text-xs font-medium text-brand-700 underline" onClick={() => void openEvidence(petitionId, evidenceId)}>
          Open the percentile printout (exhibit)
        </button>
      ) : null}
    </div>
  );
}
