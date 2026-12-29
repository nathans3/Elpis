"use client";

import { useState } from "react";
import { api } from "@/lib/api/client";
import { publicationIndex } from "@/lib/pipeline/views";
import type { EvidenceRow } from "@/lib/types";
import { openEvidence } from "@/components/evidence/open";
import { useAgentJob } from "@/components/agents/useAgentJob";

/**
 * News coverage of the petitioner's papers, found by Elpis (Altmetric when a
 * key is set, otherwise a careful news search). Results only: for each paper,
 * the outlets that covered it, the headline, the sentence quoted from each
 * article (checked word for word against the filed printout), and the
 * outlet's readership from its own About page. The user can remove an
 * article or ask Elpis to search again; there is nothing to type.
 */
export function NewsCoveragePanel({
  petitionId,
  rows,
  onChanged,
}: {
  petitionId: string;
  rows: EvidenceRow[];
  onChanged: () => void;
}) {
  const job = useAgentJob(petitionId, "news", onChanged);
  const [busy, setBusy] = useState<string | null>(null);
  const pubs = [...publicationIndex(rows.filter((row) => row.tableKey === "publications")).values()];
  const coverage = rows.filter((row) => row.tableKey === "media_coverage");
  const summaries = rows.filter((row) => row.tableKey === "media_summaries");

  const remove = async (row: EvidenceRow) => {
    setBusy(row.id);

    try {
      await api.deleteRow(petitionId, row.id);
      onChanged();
    } finally {
      setBusy(null);
    }
  };

  const status = (value: string | undefined) =>
    value === "verified" ? (
      <span className="text-emerald-700">✓ found in the article</span>
    ) : value === "unreadable" ? (
      <span className="text-amber-700">check by eye</span>
    ) : (
      <span className="text-red-600">not found in the article: left out</span>
    );

  return (
    <div className="card space-y-4 p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="max-w-2xl">
          <h4 className="font-medium text-ink">News coverage of your papers</h4>
          <p className="text-xs text-ink-faint">
            Elpis searches for news articles about each of your papers, keeps only articles that clearly refer to the paper, files each one as an exhibit, and
            quotes it word for word. Nothing to type: check the results and remove anything that is not about your work.
          </p>
        </div>
        <button type="button" className="btn-secondary px-3 py-1.5 text-xs" disabled={job.running} onClick={() => void job.run()}>
          {job.running ? "Searching the news…" : coverage.length > 0 ? "Search again" : "Find news coverage"}
        </button>
      </div>

      {job.running || job.status?.state === "needs_claude" || job.status?.state === "failed" ? (
        <p className="rounded-lg bg-sky-50/70 px-3 py-2 text-xs text-sky-900">{job.status?.message ?? "Searching…"}</p>
      ) : null}
      {job.error ? <p className="text-xs text-red-600">{job.error}</p> : null}

      {pubs.length === 0 ? (
        <p className="text-sm text-ink-soft">Add your publications first.</p>
      ) : (
        <div className="space-y-3">
          {pubs.map((pub) => {
            const articles = coverage.filter((row) => row.values.pub_row_id === pub.rowId);
            const summary = summaries.find((row) => row.values.pub_row_id === pub.rowId);

            return (
              <div key={pub.rowId} className="rounded-lg border border-stone-200 p-3 text-sm">
                <p className="font-medium text-ink">
                  {pub.number}. {pub.journal} ({pub.year})
                  <span className="ml-2 font-normal text-ink-faint">
                    {articles.length > 0
                      ? `${summary?.values.outlet_count ?? articles.length} news ${Number(summary?.values.outlet_count ?? articles.length) === 1 ? "outlet" : "outlets"} covered it`
                      : job.status?.finished.includes(pub.rowId)
                        ? "no news coverage found"
                        : "not searched yet"}
                  </span>
                </p>
                <p className="mt-0.5 line-clamp-1 text-xs text-ink-faint">{pub.title}</p>
                {articles.length > 0 ? (
                  <ul className="mt-2 space-y-2">
                    {articles.map((row) => (
                      <li key={row.id} className="rounded-md bg-paper px-3 py-2">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="font-medium text-ink">
                            {row.values.outlet}
                            {row.values.featured === "yes" ? <span className="badge ml-2 bg-brand-50 text-brand-700">Featured in the letter</span> : null}
                          </span>
                          <span className="flex items-center gap-3 text-xs">
                            {row.evidenceItemIds[0] ? (
                              <button type="button" className="text-brand-700 hover:underline" onClick={() => void openEvidence(petitionId, row.evidenceItemIds[0]!)}>
                                Open article
                              </button>
                            ) : null}
                            <button type="button" className="text-ink-faint hover:text-red-600" disabled={busy === row.id} onClick={() => void remove(row)}>
                              Remove
                            </button>
                          </span>
                        </div>
                        <p className="text-ink-soft">“{row.values.headline}”</p>
                        {row.values.acclaim_quote ? (
                          <p className="mt-1 text-xs text-ink-soft">
                            Quoted: <span className="italic">“{row.values.acclaim_quote}”</span> ({status(row.values.acclaim_quote_verification)})
                          </p>
                        ) : null}
                        {row.values.readership_quote ? (
                          <p className="mt-0.5 text-xs text-ink-soft">
                            Readership: <span className="italic">“{row.values.readership_quote}”</span> ({status(row.values.readership_quote_verification)})
                          </p>
                        ) : null}
                      </li>
                    ))}
                  </ul>
                ) : null}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
