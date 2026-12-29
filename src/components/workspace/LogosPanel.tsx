"use client";

import { useCallback, useEffect, useState } from "react";
import { api, ApiError } from "@/lib/api/client";
import type { LogoSlot } from "@/lib/figures/logos";
import type { EvidenceRow } from "@/lib/types";
import { ImageSlot } from "./FieldInput";

type FillResult = Awaited<ReturnType<typeof api.fillLogos>>[number];

/**
 * Every logo the letter shows beside a paragraph (as in the reference): USCIS,
 * editorial-board journals, featured news outlets, funders and the employer.
 * "Fill in automatically" looks each organization up on Wikipedia (exact name
 * matches only); any logo can be replaced or removed by hand.
 */
export function LogosPanel({ petitionId, rows, onChanged }: { petitionId: string; rows: EvidenceRow[]; onChanged: () => void }) {
  const [slots, setSlots] = useState<LogoSlot[] | null>(null);
  const [filling, setFilling] = useState(false);
  const [results, setResults] = useState<Record<string, FillResult>>({});
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setSlots(await api.listLogos(petitionId));
  }, [petitionId]);

  useEffect(() => {
    void load();
  }, [load, rows]);

  const fill = async () => {
    setFilling(true);
    setError(null);

    try {
      const outcome = await api.fillLogos(petitionId);
      setResults(Object.fromEntries(outcome.map((result) => [result.key, result])));
      await load();
      onChanged();
    } catch (err) {
      setError(err instanceof ApiError ? err.code : "Logos could not be filled in.");
    } finally {
      setFilling(false);
    }
  };

  const save = async (slot: LogoSlot, storagePath: string) => {
    if (slot.target.type === "input") {
      const all = await api.getInputs(petitionId);
      await api.saveInputs(petitionId, slot.target.criterionKey, {
        ...(all[slot.target.criterionKey] ?? {}),
        [slot.target.field]: storagePath,
      });
    } else {
      const target = slot.target;
      const row = rows.find((entry) => entry.id === target.rowId);

      if (!row) {
        return;
      }

      await api.upsertRow(petitionId, {
        rowId: row.id,
        criterionKey: row.criterionKey,
        tableKey: row.tableKey,
        values: { ...row.values, [target.field]: storagePath },
        evidenceItemIds: row.evidenceItemIds,
      });
    }

    setResults((prev) => {
      const next = { ...prev };
      delete next[slot.key];
      return next;
    });
    await load();
    onChanged();
  };

  if (!slots) {
    return null;
  }

  if (slots.length === 0) {
    return (
      <p className="text-sm text-ink-faint">
        No logos yet. They appear here once your record has a prior USCIS decision or NIW approval, editorial boards, featured news
        coverage, fellowships or an employer.
      </p>
    );
  }

  const missing = slots.filter((slot) => !slot.current).length;

  return (
    <div className="space-y-3">
      <div className="card flex flex-wrap items-center justify-between gap-3 p-4 text-sm">
        <p className="max-w-xl text-ink-soft">
          {missing > 0
            ? `${missing} of ${slots.length} logos are missing. Elpis can look them up on Wikipedia — only an article with exactly the organization's name is used. Check each one before filing.`
            : "Every logo the letter shows is filled in."}
        </p>
        {missing > 0 ? (
          <button type="button" className="btn-primary px-3 py-1.5 text-xs" onClick={() => void fill()} disabled={filling}>
            {filling ? "Looking up logos…" : "Fill in logos automatically"}
          </button>
        ) : null}
      </div>
      {error ? <p className="text-sm text-red-600">{error}</p> : null}
      <div className="card divide-y divide-stone-100">
        {slots.map((slot) => {
          const result = results[slot.key];

          return (
            <div key={slot.key} className="flex flex-wrap items-start gap-4 p-4">
              <div className="min-w-0 flex-1">
                <p className="font-medium text-ink">{slot.name}</p>
                <p className="text-xs text-ink-faint">Shown beside: {slot.usedFor}</p>
                {result ? (
                  <p className={`mt-1 text-xs ${result.status === "filled" ? "text-emerald-700" : result.status === "kept" ? "text-ink-faint" : "text-amber-700"}`}>
                    {result.status === "filled" ? (
                      <>
                        Filled in from{" "}
                        <a className="underline" href={result.source} target="_blank" rel="noreferrer noopener">
                          Wikipedia
                        </a>
                        . Please check it.
                      </>
                    ) : result.status === "kept" ? (
                      "Kept your logo."
                    ) : result.status === "not_found" ? (
                      "No exact match on Wikipedia — please upload this logo."
                    ) : (
                      "Wikipedia could not be reached; try again later or upload the logo."
                    )}
                  </p>
                ) : null}
              </div>
              <div className="w-full sm:w-72">
                <ImageSlot id={`logo-${slot.key}`} petitionId={petitionId} value={slot.current} onChange={(path) => void save(slot, path)} />
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
