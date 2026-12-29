"use client";

import { useState } from "react";
import { api, ApiError } from "@/lib/api/client";
import type { DocCheck, DocKind } from "@/lib/documents/kinds";
import type { EvidenceItem, EvidenceRow } from "@/lib/types";
import { DocCheckNote } from "@/components/DocCheckNote";
import { openEvidence } from "@/components/evidence/open";
import { EvidenceChooser } from "@/components/evidence/EvidenceChooser";

/**
 * The PDF cell of a table row: the attached PDF opens on click, an empty cell
 * has an "Add PDF" button (upload new or choose from the library), and an attached one can be replaced or removed, all
 * without leaving the table. With `field`, the cell edits one named PDF of the
 * row (e.g. a review's completion email) instead of the row's PDF list.
 */
export function EvidenceCell({
  petitionId,
  row,
  field,
  expectedKind,
  evidenceTags,
  evidence,
  onRowChange,
  emptyLabel = "Add PDF",
  missingNote,
  missingHref,
  chooserTitle = "Add a PDF",
}: {
  petitionId: string;
  row: EvidenceRow;
  /** A named evidence field of the row; omit for the row's PDF list. */
  field?: string;
  expectedKind: DocKind | null;
  /** Tags stored on a newly uploaded PDF (usually the criterion key). */
  evidenceTags: string[];
  /** Titles for attached PDFs, when the caller has them. */
  evidence?: EvidenceItem[];
  onRowChange: (row: EvidenceRow) => void;
  emptyLabel?: string;
  /** Shown (amber) next to the Add button, e.g. "Not open access". */
  missingNote?: string;
  /** Where the user can get the PDF themselves (e.g. the paper's PubMed page). */
  missingHref?: string;
  /** Title of the "Upload new / Choose from library" popup. */
  chooserTitle?: string;
}) {
  const [choosing, setChoosing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [check, setCheck] = useState<DocCheck | null>(null);
  const current = field ? (row.values[field] ?? "").trim() : row.evidenceItemIds[0] ?? "";
  const extra = field ? 0 : Math.max(0, row.evidenceItemIds.length - 1);
  const item = evidence?.find((entry) => entry.id === current);
  const fromPmc = !field && row.tableKey === "publications" && row.values.fulltext === "pmc";
  const label = item?.title ? item.title : fromPmc ? "PDF from PubMed Central" : "PDF";

  const save = async (nextId: string | null) => {
    const values = { ...row.values };
    let ids = [...row.evidenceItemIds];

    if (field) {
      const old = values[field] ?? "";
      values[field] = nextId ?? "";
      ids = ids.filter((id) => id !== old);

      if (nextId) ids = [nextId, ...ids.filter((id) => id !== nextId)];
    } else {
      ids = nextId ? [nextId, ...ids.slice(1)] : ids.slice(1);
    }

    if (!field && row.tableKey === "publications") {
      // The user's own PDF replaces any automatic one.
      values.fulltext = nextId ? "user" : "";
    }

    const saved = await api.upsertRow(petitionId, {
      rowId: row.id,
      criterionKey: row.criterionKey,
      tableKey: row.tableKey,
      values,
      evidenceItemIds: [...new Set(ids)],
    });
    onRowChange(saved);
  };

  const chosen = async (itemId: string, check: DocCheck | null) => {
    setError(null);
    setBusy(true);
    setCheck(check);

    try {
      await save(itemId);
    } catch (err) {
      setError(err instanceof ApiError ? (err.code === "row_invalid" ? "The PDF is in your library, but this row has other blanks to fill first." : err.code) : "Could not attach it.");
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    setBusy(true);
    setError(null);

    try {
      await save(null);
    } catch (err) {
      setError(err instanceof ApiError ? err.code : "Could not remove it.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="relative min-w-[8rem] space-y-1">
      <EvidenceChooser
        open={choosing}
        onClose={() => setChoosing(false)}
        petitionId={petitionId}
        title={chooserTitle}
        expectedKind={expectedKind}
        tags={evidenceTags}
        onChosen={(item, reading) => void chosen(item.id, reading && reading.check.match !== "yes" ? reading.check : null)}
      />
      {current ? (
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            className="inline-flex min-w-0 max-w-[14rem] items-center gap-1.5 rounded-md bg-brand-50 px-2 py-1 text-left text-xs font-medium text-brand-700 hover:bg-brand-100"
            onClick={() => void openEvidence(petitionId, current)}
            title="Open the PDF"
          >
            <span aria-hidden>📄</span>
            <span className="truncate">{busy ? "Working…" : label}</span>
            {fromPmc ? <span className="shrink-0 rounded bg-white px-1 text-[10px] text-brand-700">PMC</span> : null}
          </button>
          {extra > 0 ? <span className="text-[11px] text-ink-faint">+{extra}</span> : null}
          {/* Visible actions (a dropdown would be clipped inside scrolling tables). */}
          <button type="button" className="rounded px-1.5 py-0.5 text-[11px] font-medium text-ink-soft hover:bg-stone-100 hover:text-ink" onClick={() => setChoosing(true)} disabled={busy}>
            Replace
          </button>
          <button type="button" className="rounded px-1.5 py-0.5 text-[11px] font-medium text-red-600 hover:bg-red-50" onClick={() => void remove()} disabled={busy}>
            Remove
          </button>
        </div>
      ) : (
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            className="rounded-md border border-dashed border-[color:var(--hairline-strong)] px-2 py-1 text-xs font-medium text-brand-700 hover:border-brand-500"
            onClick={() => setChoosing(true)}
            disabled={busy}
          >
            {busy ? "Saving…" : `+ ${emptyLabel}`}
          </button>
          {missingNote ? (
            missingHref ? (
              <a href={missingHref} target="_blank" rel="noreferrer" className="text-[11px] text-amber-700 underline" title="Open the paper to download its PDF">
                {missingNote}
              </a>
            ) : (
              <span className="text-[11px] text-amber-700">{missingNote}</span>
            )
          ) : null}
        </div>
      )}
      {check ? <DocCheckNote check={check} onReplace={() => setChoosing(true)} onKeep={() => setCheck(null)} /> : null}
      {error ? <p className="text-[11px] text-red-600">{error}</p> : null}
    </div>
  );
}
