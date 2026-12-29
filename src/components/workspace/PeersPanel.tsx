"use client";

import { useState } from "react";
import { api } from "@/lib/api/client";
import type { EvidenceRow } from "@/lib/types";
import { openEvidence } from "@/components/evidence/open";
import { useAgentJob } from "@/components/agents/useAgentJob";

/**
 * VI.F h-index comparison, found by Elpis (results only): your papers,
 * citations and h-index for the last ten years against ten established
 * researchers in your field (five in the U.S., five abroad), computed the
 * same way from OpenAlex, with the printout as the exhibit. Remove a
 * researcher to have Elpis choose another on the next run.
 */
export function PeersPanel({ petitionId, rows, inputs, onChanged }: { petitionId: string; rows: EvidenceRow[]; inputs: Record<string, string>; onChanged: () => void }) {
  const job = useAgentJob(petitionId, "peers", onChanged);
  const [busy, setBusy] = useState<string | null>(null);
  const peers = rows.filter((row) => row.tableKey === "peers");
  const us = peers.filter((row) => /^(usa|us|united states)$/i.test(row.values.country ?? ""));
  const abroad = peers.filter((row) => !us.includes(row));
  const ordered = [...us, null, ...abroad];
  const avg = (field: string) => (peers.length === 0 ? 0 : peers.reduce((sum, row) => sum + Number(row.values[field] ?? 0), 0) / peers.length);

  const remove = async (row: EvidenceRow) => {
    setBusy(row.id);

    try {
      await api.deleteRow(petitionId, row.id);
      onChanged();
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="card space-y-3 p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="max-w-2xl">
          <h4 className="font-medium text-ink">Your h-index compared with established researchers</h4>
          <p className="text-xs text-ink-faint">
            Elpis computes your papers, citations and h-index for {inputs.comparison_window || "the last ten years"} from OpenAlex, then finds ten researchers in your field at leading universities (five in the U.S., five abroad) with an h-index at or below yours over the same years, and confirms each one&apos;s title on their faculty page. Nothing to type.
          </p>
        </div>
        <button type="button" className="btn-secondary px-3 py-1.5 text-xs" disabled={job.running} onClick={() => void job.run(true)}>
          {job.running ? "Comparing…" : peers.length > 0 ? "Compare again" : "Compare now"}
        </button>
      </div>
      {job.running || job.status?.state === "needs_claude" ? <p className="rounded-lg bg-sky-50/70 px-3 py-2 text-xs text-sky-900">{job.status?.message}</p> : null}
      {(job.status?.needs ?? []).map((need) => (
        <p key={need} className="rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-900">
          {need}
        </p>
      ))}
      {!inputs.my_h_index ? (
        <p className="text-sm text-ink-soft">Not compared yet. Press Run this section (your papers need PMIDs).</p>
      ) : (
        <div className="overflow-x-auto rounded-lg ring-1 ring-stone-200">
          <table className="w-full border-collapse text-sm">
            <thead>
              <tr className="bg-stone-50 text-left text-xs text-ink-faint">
                <th className="px-3 py-2">Name</th>
                <th className="px-3 py-2">Title</th>
                <th className="px-3 py-2">Affiliation</th>
                <th className="px-3 py-2">Country</th>
                <th className="px-3 py-2">Papers</th>
                <th className="px-3 py-2">Citations</th>
                <th className="px-3 py-2">h-index</th>
                <th className="px-3 py-2" />
              </tr>
            </thead>
            <tbody>
              {ordered.map((row) =>
                row === null ? (
                  <tr key="me" className="border-t border-stone-100 bg-brand-50/50 font-semibold">
                    <td className="px-3 py-2">You</td>
                    <td />
                    <td />
                    <td />
                    <td className="px-3 py-2">{inputs.my_papers}</td>
                    <td className="px-3 py-2">{inputs.my_citations}</td>
                    <td className="px-3 py-2">{inputs.my_h_index}</td>
                    <td />
                  </tr>
                ) : (
                  <tr key={row.id} className="border-t border-stone-100">
                    <td className="px-3 py-2">{row.values.name}</td>
                    <td className="px-3 py-2">{row.values.title}</td>
                    <td className="px-3 py-2">{row.values.institution}</td>
                    <td className="px-3 py-2">{row.values.country}</td>
                    <td className="px-3 py-2">{row.values.papers}</td>
                    <td className="px-3 py-2">{row.values.citations}</td>
                    <td className="px-3 py-2">{row.values.h_index}</td>
                    <td className="px-3 py-2 text-xs">
                      <button type="button" className="text-ink-faint hover:text-red-600" disabled={busy === row.id} onClick={() => void remove(row)}>
                        Remove
                      </button>
                    </td>
                  </tr>
                ),
              )}
              {peers.length > 0 ? (
                <tr className="border-t border-stone-200 text-ink-soft">
                  <td className="px-3 py-2">Average (others)</td>
                  <td />
                  <td />
                  <td />
                  <td className="px-3 py-2">{avg("papers").toFixed(1)}</td>
                  <td className="px-3 py-2">{avg("citations").toFixed(1)}</td>
                  <td className="px-3 py-2">{avg("h_index").toFixed(1)}</td>
                  <td />
                </tr>
              ) : null}
            </tbody>
          </table>
        </div>
      )}
      {inputs.comparison_evidence ? (
        <button type="button" className="text-xs font-medium text-brand-700 underline" onClick={() => void openEvidence(petitionId, inputs.comparison_evidence!)}>
          Open the comparison printout (exhibit)
        </button>
      ) : null}
    </div>
  );
}
