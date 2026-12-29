"use client";

import { publicationIndex } from "@/lib/pipeline/views";
import { nobelTableOrder } from "@/lib/research/nobel-select";
import type { EvidenceRow } from "@/lib/types";
import { openEvidence } from "@/components/evidence/open";
import { useAgentJob } from "@/components/agents/useAgentJob";

/**
 * IV.B12, found by Elpis (results only): the petitioner's most-cited paper
 * against ten papers from the same year by Nobel laureates, in the
 * reference's order (five laureates, the petitioner, five laureates), with
 * the Europe PMC citation printout and the iCite RCR record as exhibits.
 */
export function NobelPanel({
  petitionId,
  rows,
  inputs,
  onChanged,
}: {
  petitionId: string;
  rows: EvidenceRow[];
  /** major_significance inputs (written by the nobel job). */
  inputs: Record<string, string>;
  onChanged: () => void;
}) {
  const job = useAgentJob(petitionId, "nobel", onChanged);
  const laureates = rows.filter((row) => row.tableKey === "nobel_papers" && row.values.source === "elpis");
  const mine = inputs.nobel_my_pub_row_id ? publicationIndex(rows.filter((row) => row.tableKey === "publications")).get(inputs.nobel_my_pub_row_id) : undefined;
  const myCitations = Number(inputs.nobel_my_citations ?? 0);
  const entries = laureates.map((row) => ({
    who: row.values.laureate ?? "",
    pmid: row.values.pmid ?? "",
    journal: row.values.journal ?? "",
    citations: Number(row.values.citations ?? 0),
    rcr: row.values.rcr ?? "",
    me: false,
  }));
  const average = entries.length > 0 ? entries.reduce((sum, entry) => sum + entry.citations, 0) / entries.length : 0;
  const ordered = mine
    ? nobelTableOrder(entries, { who: "Your paper", pmid: mine.pmid, journal: mine.journal, citations: myCitations, rcr: inputs.nobel_my_rcr ?? "", me: true })
    : entries;

  return (
    <div className="card space-y-3 p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="max-w-2xl">
          <h4 className="font-medium text-ink">Your paper compared with Nobel laureates&apos; papers</h4>
          <p className="text-xs text-ink-faint">
            Elpis takes your most-cited paper, finds papers from the same year by Nobel laureates in Physiology or Medicine and Chemistry closest to your field, and counts every paper&apos;s citations in Europe PMC. It files the citation records (the “Cited by” line highlighted) and the RCR record as exhibits. Nothing to type.
          </p>
        </div>
        <button type="button" className="btn-secondary px-3 py-1.5 text-xs" disabled={job.running} onClick={() => void job.run(true)}>
          {job.running ? "Comparing…" : laureates.length > 0 ? "Compare again" : "Compare now"}
        </button>
      </div>
      {job.running ? <p className="rounded-lg bg-sky-50/70 px-3 py-2 text-xs text-sky-900">{job.status?.message ?? "Comparing…"}</p> : null}
      {job.error ? <p className="text-xs text-red-600">{job.error}</p> : null}
      {laureates.length === 0 || !mine ? (
        <p className="text-sm text-ink-soft">{job.status?.log?.at(-1) ?? "Not compared yet. Press Run this section (your papers need PMIDs)."}</p>
      ) : (
        <>
          <p className="text-sm text-ink-soft">
            Your {inputs.nobel_year} paper in {mine.journal} has <strong className="text-ink">{myCitations}</strong> citations; the {laureates.length} laureates&apos; papers average{" "}
            <strong className="text-ink">{average.toFixed(1)}</strong>
            {myCitations > average ? " — yours is cited more." : myCitations * 1.15 >= average ? " — comparable." : " — higher than yours, so the letter leaves this comparison out."}
            {inputs.nobel_field ? ` Field: ${inputs.nobel_field}.` : ""}
          </p>
          <div className="overflow-x-auto rounded-lg ring-1 ring-stone-200">
            <table className="w-full border-collapse text-sm">
              <thead>
                <tr className="bg-stone-50 text-left text-xs text-ink-faint">
                  <th className="px-3 py-2">Author</th>
                  <th className="px-3 py-2">PMID</th>
                  <th className="px-3 py-2">Journal</th>
                  <th className="px-3 py-2">Citations</th>
                  <th className="px-3 py-2">RCR</th>
                </tr>
              </thead>
              <tbody>
                {ordered.map((entry) => (
                  <tr key={`${entry.who}-${entry.pmid}`} className={`border-t border-stone-100 ${entry.me ? "bg-brand-50/50 font-semibold" : ""}`}>
                    <td className="px-3 py-2">{entry.who}</td>
                    <td className="px-3 py-2">{entry.pmid}</td>
                    <td className="max-w-[16rem] px-3 py-2">{entry.journal}</td>
                    <td className="px-3 py-2">{entry.citations}</td>
                    <td className="px-3 py-2">{entry.rcr || "—"}</td>
                  </tr>
                ))}
                <tr className="border-t border-stone-200 font-semibold">
                  <td className="px-3 py-2">Average (Nobel laureates)</td>
                  <td />
                  <td />
                  <td className="px-3 py-2">{average.toFixed(1)}</td>
                  <td />
                </tr>
              </tbody>
            </table>
          </div>
          <p className="flex flex-wrap gap-4 text-xs">
            {inputs.nobel_citations_evidence ? (
              <button type="button" className="text-brand-700 underline" onClick={() => void openEvidence(petitionId, inputs.nobel_citations_evidence!)}>
                Citation records (Europe PMC)
              </button>
            ) : null}
            {inputs.nobel_rcr_evidence ? (
              <button type="button" className="text-brand-700 underline" onClick={() => void openEvidence(petitionId, inputs.nobel_rcr_evidence!)}>
                RCR record (iCite)
              </button>
            ) : null}
          </p>
        </>
      )}
    </div>
  );
}
