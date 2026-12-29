"use client";

import { useMemo } from "react";
import { renderChartSvg } from "@/lib/figures/charts";
import { listPhrase } from "@/lib/drafting/templates/significance";
import { openEvidence } from "@/components/evidence/open";
import { useAgentJob } from "@/components/agents/useAgentJob";

/**
 * IV.B2 citation history, filled by Elpis from OpenAlex, Europe PMC and
 * Semantic Scholar (results only): totals, the countries and continents of
 * the citing researchers on a world map, and the analysis printout filed as
 * the exhibit. Recomputed whenever the section runs.
 */
export function CitationHistoryPanel({
  petitionId,
  inputs,
  onChanged,
}: {
  petitionId: string;
  /** major_significance inputs (written by the citations job). */
  inputs: Record<string, string>;
  onChanged: () => void;
}) {
  const job = useAgentJob(petitionId, "citations", onChanged);
  const countries = useMemo(() => {
    try {
      return JSON.parse(inputs.citing_country_counts ?? "[]") as { code: string; count: number }[];
    } catch {
      return [];
    }
  }, [inputs.citing_country_counts]);
  const map = useMemo(() => (countries.length > 0 ? renderChartSvg({ type: "world", countries }).svg : null), [countries]);
  const tiles: [string, string | undefined][] = [
    ["Citations", inputs.openalex_total],
    ["Citing papers", inputs.openalex_citing_works],
    ["Institutions", inputs.citing_institutes],
    ["Countries", inputs.citing_countries],
    ["Research fields", inputs.citing_fields],
    ["Funding agencies", inputs.citing_funders],
  ];

  return (
    <div className="card space-y-3 p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="max-w-2xl">
          <h4 className="font-medium text-ink">Who cites your work</h4>
          <p className="text-xs text-ink-faint">Elpis counts every paper that cites yours (OpenAlex, Europe PMC, Semantic Scholar) and files the analysis as an exhibit. Nothing to type.</p>
        </div>
        <button type="button" className="btn-secondary px-3 py-1.5 text-xs" disabled={job.running} onClick={() => void job.run(true)}>
          {job.running ? "Counting…" : inputs.openalex_total ? "Count again" : "Count now"}
        </button>
      </div>
      {job.running ? <p className="rounded-lg bg-sky-50/70 px-3 py-2 text-xs text-sky-900">{job.status?.message ?? "Counting…"}</p> : null}
      {job.error ? <p className="text-xs text-red-600">{job.error}</p> : null}
      {!inputs.openalex_total ? (
        <p className="text-sm text-ink-soft">Not counted yet. Press Run this section (or Count now); your papers need PMIDs.</p>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
            {tiles.map(([label, value]) => (
              <div key={label} className="rounded-lg bg-paper px-3 py-2">
                <p className="text-lg font-semibold text-ink">{value || "0"}</p>
                <p className="text-xs text-ink-faint">{label}</p>
              </div>
            ))}
          </div>
          {inputs.citing_continents ? <p className="text-sm text-ink-soft">Continents: {listPhrase(inputs.citing_continents)}.</p> : null}
          {inputs.notable_institutions ? <p className="text-sm text-ink-soft">Including: {listPhrase(inputs.notable_institutions)}.</p> : null}
          {map ? (
            // eslint-disable-next-line @next/next/no-img-element -- inline SVG figure
            <img alt="World map of the countries of the researchers who cited your work" className="w-full rounded-lg ring-1 ring-stone-200" src={`data:image/svg+xml;utf8,${encodeURIComponent(map)}`} />
          ) : null}
          {inputs.openalex_evidence ? (
            <button type="button" className="text-xs font-medium text-brand-700 underline" onClick={() => void openEvidence(petitionId, inputs.openalex_evidence!)}>
              Open the citation analysis (exhibit)
            </button>
          ) : null}
        </>
      )}
    </div>
  );
}
