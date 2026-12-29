"use client";

import { useMemo, useState } from "react";
import { api } from "@/lib/api/client";
import { publicationIndex } from "@/lib/pipeline/views";
import type { EvidenceRow } from "@/lib/types";
import { openEvidence } from "@/components/evidence/open";
import { useAgentJob } from "@/components/agents/useAgentJob";

interface IndexedWork {
  key: string;
  pubRowId: string;
  title: string;
  journal: string;
  year: number;
  institutions: string[];
  countries: string[];
  sources: string[];
}

/**
 * The papers that cite the petitioner's work, found and studied by Elpis
 * (results only). For each of the petitioner's papers: a table in the
 * publications format (No | Year | Journal | Title | Affiliations | Evidence)
 * with the shortlisted, read and featured papers first; then the selective
 * recognitions. The user can remove an entry or run the research again.
 */
export function CitationsPanel({
  petitionId,
  rows,
  index,
  mode,
  onChanged,
}: {
  petitionId: string;
  rows: EvidenceRow[];
  /** inputs.citation_index: per publication row id, the JSON list of citing papers. */
  index: Record<string, string> | undefined;
  mode: "cited" | "selective";
  onChanged: () => void;
}) {
  const job = useAgentJob(petitionId, "citations", onChanged);
  const [open, setOpen] = useState<string[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const pubs = [...publicationIndex(rows.filter((row) => row.tableKey === "publications")).values()];
  const read = rows.filter((row) => row.tableKey === "citing_works");
  const recognitions = rows.filter((row) => row.tableKey === "selective_recognitions");
  const shortlist = useMemo(() => {
    try {
      return new Set(JSON.parse(index?.shortlist ?? "[]") as string[]);
    } catch {
      return new Set<string>();
    }
  }, [index?.shortlist]);
  const works = (pubRowId: string): IndexedWork[] => {
    try {
      return JSON.parse(index?.[pubRowId] ?? "[]") as IndexedWork[];
    } catch {
      return [];
    }
  };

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
    <div className="card space-y-4 p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="max-w-2xl">
          <h4 className="font-medium text-ink">{mode === "cited" ? "Papers that cite your work" : "Reviews that chose your paper"}</h4>
          <p className="text-xs text-ink-faint">
            {mode === "cited"
              ? "Elpis finds every paper citing yours, shortlists well-known institutions and journals from as many countries as possible, files each as an exhibit, and reads it to see how often and how it used your work. The 2–3 most telling become worked examples. Nothing to type."
              : "From the same research: review articles that discuss only a small set of studies and chose yours. Nothing to type."}
          </p>
        </div>
        <button type="button" className="btn-secondary px-3 py-1.5 text-xs" disabled={job.running} onClick={() => void job.run(true)}>
          {job.running ? "Researching…" : read.length > 0 ? "Research again" : "Research now"}
        </button>
      </div>
      {job.running || job.status?.state === "failed" ? <p className="rounded-lg bg-sky-50/70 px-3 py-2 text-xs text-sky-900">{job.status?.message ?? "Researching…"}</p> : null}
      {(job.status?.needs ?? []).map((need) => (
        <p key={need} className="rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-900">
          {need}
        </p>
      ))}
      {job.error ? <p className="text-xs text-red-600">{job.error}</p> : null}

      {mode === "selective" ? (
        recognitions.length === 0 ? (
          <p className="text-sm text-ink-soft">No review article has been found that chose your paper among a small set.</p>
        ) : (
          <ul className="space-y-2">
            {recognitions.map((row) => (
              <li key={row.id} className="rounded-lg bg-paper px-3 py-2 text-sm">
                <p className="text-ink">
                  A PubMed search for “{row.values.keyword}” gives {Number(row.values.results_count).toLocaleString("en-US")} results; {row.values.authors} chose {row.values.selected_count} studies, including yours.
                </p>
                <p className="mt-1 flex gap-3 text-xs">
                  {row.values.search_evidence ? (
                    <button type="button" className="text-brand-700 underline" onClick={() => void openEvidence(petitionId, row.values.search_evidence!)}>
                      Search printout
                    </button>
                  ) : null}
                  {row.values.highlight_evidence ? (
                    <button type="button" className="text-brand-700 underline" onClick={() => void openEvidence(petitionId, row.values.highlight_evidence!)}>
                      The review
                    </button>
                  ) : null}
                  <button type="button" className="text-ink-faint hover:text-red-600" disabled={busy === row.id} onClick={() => void remove(row)}>
                    Remove
                  </button>
                </p>
              </li>
            ))}
          </ul>
        )
      ) : pubs.length === 0 ? (
        <p className="text-sm text-ink-soft">Add your publications (with PMIDs) first.</p>
      ) : (
        pubs.map((pub) => {
          const list = works(pub.rowId);
          const studied = read.filter((row) => row.values.pub_row_id === pub.rowId);
          const studiedKeys = new Set(studied.map((row) => row.values.citing_key));
          const rest = list.filter((work) => !studiedKeys.has(work.key));
          const ordered = [...rest].sort((a, b) => Number(shortlist.has(`${b.pubRowId}|${b.key}`)) - Number(shortlist.has(`${a.pubRowId}|${a.key}`)) || b.year - a.year);
          const expanded = open.includes(pub.rowId);
          const shown = expanded ? ordered : ordered.slice(0, 8);

          return (
            <div key={pub.rowId} className="space-y-2">
              <p className="text-sm font-medium text-ink">
                {pub.number}. {pub.journal} ({pub.year}){pub.pmid ? ` · PMID ${pub.pmid}` : ""}
                <span className="ml-2 font-normal text-ink-faint">{list.length > 0 ? `cited by ${list.length} papers` : "not researched yet"}</span>
              </p>
              {list.length > 0 ? (
                <div className="overflow-x-auto rounded-lg ring-1 ring-stone-200">
                  <table className="w-full border-collapse text-sm">
                    <thead>
                      <tr className="bg-stone-50 text-left text-xs text-ink-faint">
                        <th className="px-2 py-1.5">No</th>
                        <th className="px-2 py-1.5">Year</th>
                        <th className="px-2 py-1.5">Journal</th>
                        <th className="px-2 py-1.5">Title</th>
                        <th className="px-2 py-1.5">Affiliations</th>
                        <th className="px-2 py-1.5">Evidence</th>
                      </tr>
                    </thead>
                    <tbody>
                      {studied.map((row, position) => (
                        <tr key={row.id} className="border-t border-stone-100 bg-brand-50/30 align-top">
                          <td className="px-2 py-1.5 text-ink-faint">{position + 1}</td>
                          <td className="px-2 py-1.5">{row.values.citing_year}</td>
                          <td className="max-w-[12rem] px-2 py-1.5">{row.values.citing_journal}</td>
                          <td className="max-w-[22rem] px-2 py-1.5">
                            <p className="line-clamp-2" title={row.values.citing_title}>
                              {row.values.citing_title}
                            </p>
                            <p className="mt-1 text-xs text-ink-soft">{row.values.commentary}</p>
                            <p className="mt-1 flex flex-wrap gap-1 text-[11px]">
                              {row.values.featured === "yes" ? <span className="badge bg-brand-50 text-brand-700">Worked example</span> : null}
                              <span className="badge bg-stone-100 text-ink-soft">cited {row.values.times_cited || "?"}×{row.values.sections ? ` · ${row.values.sections}` : ""}</span>
                              {row.values.excerpt_verification === "verified" ? <span className="badge bg-emerald-50 text-emerald-800">quote checked</span> : null}
                            </p>
                          </td>
                          <td className="max-w-[16rem] px-2 py-1.5 text-xs text-ink-soft">
                            {row.values.affiliations}
                            {row.values.countries ? <span className="block text-ink-faint">{row.values.countries}</span> : null}
                          </td>
                          <td className="whitespace-nowrap px-2 py-1.5 text-xs">
                            {row.evidenceItemIds[0] ? (
                              <button type="button" className="text-brand-700 underline" onClick={() => void openEvidence(petitionId, row.evidenceItemIds[0]!)}>
                                Open PDF
                              </button>
                            ) : null}
                            <button type="button" className="ml-2 text-ink-faint hover:text-red-600" disabled={busy === row.id} onClick={() => void remove(row)}>
                              Remove
                            </button>
                          </td>
                        </tr>
                      ))}
                      {shown.map((work, position) => (
                        <tr key={work.key} className="border-t border-stone-100 align-top">
                          <td className="px-2 py-1.5 text-ink-faint">{studied.length + position + 1}</td>
                          <td className="px-2 py-1.5">{work.year || ""}</td>
                          <td className="max-w-[12rem] px-2 py-1.5">{work.journal}</td>
                          <td className="max-w-[22rem] px-2 py-1.5">
                            <p className="line-clamp-2" title={work.title}>
                              {work.title}
                            </p>
                            {shortlist.has(`${work.pubRowId}|${work.key}`) ? <span className="badge mt-1 bg-sky-50 text-sky-800">Shortlisted</span> : null}
                          </td>
                          <td className="max-w-[16rem] px-2 py-1.5 text-xs text-ink-soft">
                            {work.institutions.slice(0, 3).join("; ")}
                            {work.countries.length > 0 ? <span className="block text-ink-faint">{work.countries.join(", ")}</span> : null}
                          </td>
                          <td className="px-2 py-1.5 text-xs text-ink-faint">
                            {shortlist.has(`${work.pubRowId}|${work.key}`) ? "Filed once read" : "Not filed"}
                            <span className="block">Listed in {work.sources.join(", ")}</span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : null}
              {ordered.length > 8 ? (
                <button type="button" className="text-xs font-medium text-brand-700" onClick={() => setOpen((current) => (expanded ? current.filter((id) => id !== pub.rowId) : [...current, pub.rowId]))}>
                  {expanded ? "Show fewer" : `Show all ${ordered.length + studied.length} citing papers`}
                </button>
              ) : null}
            </div>
          );
        })
      )}
    </div>
  );
}
