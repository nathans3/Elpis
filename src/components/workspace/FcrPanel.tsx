"use client";

import { publicationIndex } from "@/lib/pipeline/views";
import type { EvidenceRow } from "@/lib/types";
import { openEvidence } from "@/components/evidence/open";
import { useAgentJob } from "@/components/agents/useAgentJob";

/**
 * IV.B11 Field Citation Ratio, read by Elpis from each paper's public
 * Dimensions page (results only): the FCR, Dimensions' own sentence on how
 * cited the paper is (checked word for word against the filed page), and
 * the page itself as the exhibit.
 */
export function FcrPanel({ petitionId, rows, onChanged }: { petitionId: string; rows: EvidenceRow[]; onChanged: () => void }) {
  const job = useAgentJob(petitionId, "dimensions", onChanged);
  const pubs = [...publicationIndex(rows.filter((row) => row.tableKey === "publications")).values()];
  const metricOf = (rowId: string) => rows.find((row) => row.tableKey === "publication_metrics" && row.values.pub_row_id === rowId);
  const found = pubs.filter((pub) => metricOf(pub.rowId)?.values.fcr);

  return (
    <div className="card space-y-3 p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="max-w-2xl">
          <h4 className="font-medium text-ink">Field Citation Ratio (Dimensions)</h4>
          <p className="text-xs text-ink-faint">
            Elpis reads each paper&apos;s public Dimensions page by its PMID, files the page as an exhibit and copies Dimensions&apos; own wording (e.g. “extremely highly cited”). Nothing to type.
          </p>
        </div>
        <button type="button" className="btn-secondary px-3 py-1.5 text-xs" disabled={job.running} onClick={() => void job.run(true)}>
          {job.running ? "Reading…" : found.length > 0 ? "Read again" : "Read now"}
        </button>
      </div>
      {job.running ? <p className="rounded-lg bg-sky-50/70 px-3 py-2 text-xs text-sky-900">{job.status?.message ?? "Reading…"}</p> : null}
      {job.error ? <p className="text-xs text-red-600">{job.error}</p> : null}
      {pubs.length === 0 ? (
        <p className="text-sm text-ink-soft">Add your publications (with PMIDs) first.</p>
      ) : (
        <div className="overflow-x-auto rounded-lg ring-1 ring-stone-200">
          <table className="w-full border-collapse text-sm">
            <thead>
              <tr className="bg-stone-50 text-left text-xs text-ink-faint">
                <th className="px-3 py-2">No</th>
                <th className="px-3 py-2">Journal</th>
                <th className="px-3 py-2">FCR</th>
                <th className="px-3 py-2">Dimensions says</th>
                <th className="px-3 py-2">Evidence</th>
              </tr>
            </thead>
            <tbody>
              {pubs.map((pub) => {
                const metric = metricOf(pub.rowId);

                return (
                  <tr key={pub.rowId} className="border-t border-stone-100 align-top">
                    <td className="px-3 py-2 text-ink-faint">{pub.number}</td>
                    <td className="px-3 py-2">
                      {pub.journal} ({pub.year})
                    </td>
                    <td className="px-3 py-2 font-medium">{metric?.values.fcr || "—"}</td>
                    <td className="max-w-[26rem] px-3 py-2 text-xs text-ink-soft">
                      {metric?.values.fcr_quote ? <span className="italic">“{metric.values.fcr_quote}”</span> : metric?.values.fcr ? "No highly-cited wording" : job.status?.finished.includes(pub.rowId) ? "No FCR on Dimensions yet" : "Not read yet"}
                    </td>
                    <td className="px-3 py-2 text-xs">
                      {metric?.values.fcr_evidence ? (
                        <button type="button" className="text-brand-700 underline" onClick={() => void openEvidence(petitionId, metric.values.fcr_evidence!)}>
                          Dimensions page
                        </button>
                      ) : null}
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
