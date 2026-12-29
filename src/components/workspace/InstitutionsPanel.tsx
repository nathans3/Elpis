"use client";

import { institutionKey } from "@/lib/pipeline/affiliation";
import type { EvidenceRow } from "@/lib/types";
import { openEvidence } from "@/components/evidence/open";
import { useAgentJob } from "@/components/agents/useAgentJob";

/**
 * VI.A: the standing of every institution you worked at (from your CV's
 * positions) and of the comparison researchers' institutions, checked by
 * Elpis: the Carnegie Classification (U.S.) or QS World University Rankings
 * (elsewhere), each with its page filed as the exhibit. Results only.
 */
export function InstitutionsPanel({ petitionId, rows, employer, onChanged }: { petitionId: string; rows: EvidenceRow[]; employer: string; onChanged: () => void }) {
  const job = useAgentJob(petitionId, "institutions", onChanged);
  const positions = rows.filter((row) => row.tableKey === "employment_history");
  const names = new Map<string, { name: string; role: string }>();
  const add = (name: string, role: string) => {
    const key = institutionKey(name);

    if (key && !names.has(key)) names.set(key, { name: name.trim(), role });
  };

  if (employer.trim()) add(employer, "Current employer");
  positions.forEach((row) => add(row.values.employer ?? "", row.values.current === "yes" ? "Current employer" : "Past employer"));
  rows.filter((row) => row.tableKey === "peers").forEach((row) => add(row.values.institution ?? "", "Comparison researcher"));

  const profileOf = (key: string) => rows.find((row) => row.tableKey === "institutions" && row.values.institution_key === key);

  return (
    <div className="card space-y-3 p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="max-w-2xl">
          <h4 className="font-medium text-ink">Standing of your institutions</h4>
          <p className="text-xs text-ink-faint">
            For every place you worked (from your CV) Elpis checks the Carnegie Classification (U.S.) or the QS World University Rankings (elsewhere) and files the page. Only a confirmed classification or rank is used. Nothing to type: fix your positions above only if your CV was read wrong.
          </p>
        </div>
        <button type="button" className="btn-secondary px-3 py-1.5 text-xs" disabled={job.running} onClick={() => void job.run(true)}>
          {job.running ? "Checking…" : "Check again"}
        </button>
      </div>
      {job.running || job.status?.state === "needs_claude" ? <p className="rounded-lg bg-sky-50/70 px-3 py-2 text-xs text-sky-900">{job.status?.message}</p> : null}
      {names.size === 0 ? (
        <p className="text-sm text-ink-soft">Upload your CV (Setup) so Elpis can read your positions.</p>
      ) : (
        <div className="overflow-x-auto rounded-lg ring-1 ring-stone-200">
          <table className="w-full border-collapse text-sm">
            <thead>
              <tr className="bg-stone-50 text-left text-xs text-ink-faint">
                <th className="px-3 py-2">Institution</th>
                <th className="px-3 py-2">Role</th>
                <th className="px-3 py-2">Standing</th>
                <th className="px-3 py-2">Evidence</th>
              </tr>
            </thead>
            <tbody>
              {[...names.entries()].map(([key, entry]) => {
                const profile = profileOf(key);
                const evidence = profile?.values.carnegie_evidence || profile?.values.ranking_evidence;
                const standing = profile?.values.carnegie
                  ? `${profile.values.carnegie} (Carnegie Classification)`
                  : profile?.values.world_ranking || (job.status?.finished.includes(key) ? "Not confirmed: not used" : "Not checked yet");

                return (
                  <tr key={key} className="border-t border-stone-100">
                    <td className="px-3 py-2 font-medium text-ink">{entry.name}</td>
                    <td className="px-3 py-2 text-ink-soft">{entry.role}</td>
                    <td className="px-3 py-2">{standing}</td>
                    <td className="px-3 py-2 text-xs">
                      {evidence ? (
                        <button type="button" className="text-brand-700 underline" onClick={() => void openEvidence(petitionId, evidence)}>
                          Page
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
