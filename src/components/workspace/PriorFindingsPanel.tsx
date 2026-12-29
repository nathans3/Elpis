"use client";

import Link from "next/link";
import { useState } from "react";
import { api } from "@/lib/api/client";
import { PRIOR_FINDING_KINDS } from "@/lib/criteria/tables";
import type { EvidenceRow } from "@/lib/types";
import { openEvidence } from "@/components/evidence/open";
import { useAgentJob } from "@/components/agents/useAgentJob";

/**
 * What previous USCIS decisions said about this criterion, read by Elpis
 * from the decision PDFs. Results only: each quotation shows whether it was
 * found word for word in the decision, and can be removed. Nothing to type.
 */
export function PriorFindingsPanel({
  petitionId,
  rows,
  criteria,
  hasDecision,
  onChanged,
}: {
  petitionId: string;
  rows: EvidenceRow[];
  /** Which criteria's findings to show. */
  criteria: string[];
  hasDecision: boolean;
  onChanged: () => void;
}) {
  const findings = rows.filter((row) => row.tableKey === "prior_findings" && criteria.includes(row.values.criterion ?? ""));
  const job = useAgentJob(petitionId, "decisions", onChanged);
  const [busy, setBusy] = useState<string | null>(null);
  const kindLabel = (kind: string) => PRIOR_FINDING_KINDS.find((option) => option.value === kind)?.label ?? kind;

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
        <div>
          <h4 className="font-medium text-ink">What your previous USCIS decision says</h4>
          <p className="text-xs text-ink-faint">
            Elpis reads every decision you uploaded and quotes the officer word for word where it helps this criterion. Nothing to type.
          </p>
        </div>
        {hasDecision ? (
          <button type="button" className="btn-secondary px-3 py-1.5 text-xs" disabled={job.running} onClick={() => void job.run(true)}>
            {job.running ? "Reading decisions…" : "Read decisions again"}
          </button>
        ) : null}
      </div>

      {!hasDecision ? (
        <p className="text-sm text-ink-soft">
          No previous decision uploaded.{" "}
          <Link href={`/petitions/${petitionId}/intake?step=profile`} className="text-brand-700 underline">
            Add it in About you
          </Link>{" "}
          if you had an earlier petition; otherwise this part is simply left out.
        </p>
      ) : findings.length === 0 ? (
        <p className="text-sm text-ink-soft">
          {job.running ? job.status?.message ?? "Reading…" : job.status?.state === "needs_claude" ? job.status.message : "Nothing in your decisions supports this criterion yet."}
        </p>
      ) : (
        <ul className="space-y-2">
          {findings.map((row) => {
            const state = row.values.quote_verification;

            return (
              <li key={row.id} className="rounded-lg bg-paper px-3 py-2 text-sm">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-medium text-ink-soft">{kindLabel(row.values.kind ?? "")}</span>
                  <span className="flex items-center gap-2 text-xs">
                    {state === "verified" ? (
                      <span className="text-emerald-700">✓ Found word for word in the decision</span>
                    ) : state === "unreadable" ? (
                      <span className="text-amber-700">Scanned decision: check this quote by eye</span>
                    ) : (
                      <span className="text-red-600">Not found in the decision: it is left out</span>
                    )}
                    {row.values.decision_evidence ? (
                      <button type="button" className="text-brand-700 underline" onClick={() => void openEvidence(petitionId, row.values.decision_evidence!)}>
                        Open decision
                      </button>
                    ) : null}
                    <button type="button" className="text-ink-faint hover:text-red-600" disabled={busy === row.id} onClick={() => void remove(row)}>
                      Remove
                    </button>
                  </span>
                </div>
                <p className="mt-1 italic text-ink">“{row.values.quote}”</p>
              </li>
            );
          })}
        </ul>
      )}
      {job.error ? <p className="text-xs text-red-600">{job.error}</p> : null}
    </div>
  );
}
