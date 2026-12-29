"use client";

import { useState } from "react";
import { api, ApiError } from "@/lib/api/client";
import { blankFields } from "@/lib/records/review";
import type { EvidenceRow } from "@/lib/types";
import type { DocKind } from "@/lib/documents/kinds";
import { authorRoleLabel } from "@/lib/pipeline/author-role";
import { EvidenceCell } from "@/components/workspace/EvidenceCell";
import { RowActions } from "@/components/workspace/TableEditor";

/** A PDF column: the row's PDF list, or one named evidence field of the row. */
export interface ReviewPdfColumn {
  field?: string;
  label: string;
  kind: DocKind | null;
  required?: boolean;
}

export interface ReviewColumn {
  fieldKey: string;
  label: string;
  required?: boolean;
  options?: { value: string; label: string }[];
}

/**
 * The read-through step after each intake table: every saved row, with the
 * cells Elpis filled automatically marked, blanks in amber and an Edit button
 * on each row. Missing cells are flagged but never block continuing.
 */
export function TableReview({
  petitionId,
  title,
  rows,
  columns,
  onRowsChange,
  onConfirm,
  onAddMore,
  confirming,
  confirmLabel,
  pdfColumns = [{ label: "PDF", kind: null }],
  evidenceTags = [],
  autoLabel = "PubMed",
}: {
  petitionId: string;
  title: string;
  rows: EvidenceRow[];
  columns: ReviewColumn[];
  onRowsChange: (rows: EvidenceRow[]) => void;
  onConfirm: () => void;
  onAddMore: () => void;
  confirming: boolean;
  confirmLabel: string;
  pdfColumns?: ReviewPdfColumn[];
  /** Tags stored on PDFs uploaded from the table. */
  evidenceTags?: string[];
  /** The chip on automatically filled cells. */
  autoLabel?: string;
}) {
  const [editing, setEditing] = useState<string | null>(null);
  const [draft, setDraft] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const required = columns.filter((column) => column.required).map((column) => column.fieldKey);
  const missingPdf = (row: EvidenceRow) =>
    pdfColumns.some((column) => column.required && (column.field ? !(row.values[column.field] ?? "").trim() : row.evidenceItemIds.length === 0));
  // Blank cells and missing PDFs are flagged, never blocking: they can be filled in later.
  const missingRows = rows.filter((row) => blankFields(row, required).length > 0 || missingPdf(row)).length;

  const save = async (row: EvidenceRow) => {
    setBusy(true);
    setError(null);

    try {
      const saved = await api.upsertRow(petitionId, {
        rowId: row.id,
        criterionKey: row.criterionKey,
        tableKey: row.tableKey,
        // Whatever the user typed is theirs now, not PubMed's.
        values: {
          ...row.values,
          ...draft,
          needs_input: "",
          autofilled: (row.values.autofilled ?? "")
            .split(",")
            .filter((field) => field && (draft[field] === undefined || draft[field] === row.values[field]))
            .join(","),
        },
        evidenceItemIds: row.evidenceItemIds,
      });
      onRowsChange(rows.map((entry) => (entry.id === row.id ? saved : entry)));
      setEditing(null);
    } catch (err) {
      setError(err instanceof ApiError ? err.code : "Could not save this row.");
    } finally {
      setBusy(false);
    }
  };

  const remove = async (row: EvidenceRow) => {
    setBusy(true);

    try {
      await api.deleteRow(petitionId, row.id);
      onRowsChange(rows.filter((entry) => entry.id !== row.id));
    } finally {
      setBusy(false);
    }
  };

  const display = (column: ReviewColumn, value: string, row: EvidenceRow) =>
    column.fieldKey === "author_role"
      ? authorRoleLabel(value, Number(row.values.author_position) || undefined, Number(row.values.author_count) || undefined) || value
      : (column.options?.find((option) => option.value === value)?.label ?? value);

  return (
    <div className="space-y-4">
      <div className="rounded-2xl border border-brand-200 bg-brand-50/50 p-4 text-sm">
        <p className="font-semibold text-ink">Read through your {title.toLowerCase()} before you continue.</p>
        <p className="mt-1 text-ink-soft">
          This is the table that goes into your petition. Check every row against your documents: cells marked{" "}
          <span className="badge bg-sky-50 text-sky-800">{autoLabel}</span> were filled automatically. Fix anything that is wrong with Edit;
          amber cells still need you. Click a PDF to open it, or upload one straight into an empty cell.
        </p>
      </div>

      <div className="card overflow-x-auto p-0">
        <table className="w-full border-collapse text-sm">
          <thead>
            <tr className="border-b border-stone-200/70">
              <th className="w-10 px-4 py-2.5 text-left text-xs font-semibold text-ink-faint">No</th>
              {columns.map((column) => (
                <th key={column.fieldKey} className="px-4 py-2.5 text-left text-xs font-semibold text-ink-faint">
                  {column.label}
                </th>
              ))}
              {pdfColumns.map((column) => (
                <th key={column.field ?? "pdf"} className="px-4 py-2.5 text-left text-xs font-semibold text-ink-faint">
                  {column.label}
                  {column.required ? <span className="ml-0.5 text-red-500">*</span> : null}
                </th>
              ))}
              <th className="sticky right-0 bg-white px-2 py-2.5 text-right text-xs font-semibold text-ink-faint shadow-[-6px_0_8px_-6px_rgba(0,0,0,0.12)]">Actions</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row, index) => {
              const blanks = blankFields(row, required);
              const auto = (row.values.autofilled ?? "").split(",");

              return editing === row.id ? (
                <tr key={row.id} className="border-b border-stone-100 bg-slate-50">
                  <td className="px-4 py-3 align-top text-ink-faint">{index + 1}</td>
                  {columns.map((column) => (
                    <td key={column.fieldKey} className="px-2 py-2 align-top">
                      {column.options ? (
                        <select
                          className="input text-sm"
                          value={draft[column.fieldKey] ?? row.values[column.fieldKey] ?? ""}
                          onChange={(e) => setDraft({ ...draft, [column.fieldKey]: e.target.value })}
                        >
                          <option value="">—</option>
                          {column.options.map((option) => (
                            <option key={option.value} value={option.value}>
                              {option.label}
                            </option>
                          ))}
                        </select>
                      ) : (row.values[column.fieldKey] ?? "").length > 50 || /title/.test(column.fieldKey) ? (
                        <textarea
                          className="input min-h-[64px] text-sm"
                          value={draft[column.fieldKey] ?? row.values[column.fieldKey] ?? ""}
                          onChange={(e) => setDraft({ ...draft, [column.fieldKey]: e.target.value })}
                        />
                      ) : (
                        <input
                          className="input text-sm"
                          value={draft[column.fieldKey] ?? row.values[column.fieldKey] ?? ""}
                          onChange={(e) => setDraft({ ...draft, [column.fieldKey]: e.target.value })}
                        />
                      )}
                    </td>
                  ))}
                  {pdfColumns.map((column) => (
                    <td key={column.field ?? "pdf"} className="px-2 py-2 align-top">
                      <EvidenceCell
                        petitionId={petitionId}
                        row={row}
                        field={column.field}
                        expectedKind={column.kind}
                        evidenceTags={evidenceTags.length > 0 ? evidenceTags : [row.criterionKey]}
                        onRowChange={(saved) => onRowsChange(rows.map((entry) => (entry.id === saved.id ? saved : entry)))}
                        emptyLabel={column.required ? "Add PDF (recommended)" : "Add PDF"}
                        chooserTitle={column.label === "PDF" ? "Add the PDF" : column.label}
                      />
                    </td>
                  ))}
                  <td className="sticky right-0 whitespace-nowrap bg-slate-50 px-2 py-2 text-right align-top shadow-[-6px_0_8px_-6px_rgba(0,0,0,0.12)]">
                    <button type="button" className="btn-primary px-3 py-1 text-xs" disabled={busy} onClick={() => void save(row)}>
                      Save
                    </button>
                    <button type="button" className="ml-1 text-xs text-ink-faint" onClick={() => setEditing(null)}>
                      Cancel
                    </button>
                  </td>
                </tr>
              ) : (
                <tr key={row.id} className="border-b border-stone-100 last:border-0">
                  <td className="px-4 py-3 align-top text-ink-faint">{index + 1}</td>
                  {columns.map((column) => {
                    const value = row.values[column.fieldKey] ?? "";
                    const blank = blanks.includes(column.fieldKey);

                    return (
                      <td key={column.fieldKey} className={`px-4 py-3 align-top ${blank ? "bg-amber-50" : ""}`}>
                        {blank ? (
                          <span className="text-xs font-medium text-amber-800">needs input</span>
                        ) : (
                          <span className="text-ink">{display(column, value, row) || "—"}</span>
                        )}
                        {!blank && auto.includes(column.fieldKey) ? <span className="badge ml-1.5 bg-sky-50 text-sky-800">{autoLabel}</span> : null}
                      </td>
                    );
                  })}
                  {pdfColumns.map((column) => {
                    const empty = column.field ? !(row.values[column.field] ?? "").trim() : row.evidenceItemIds.length === 0;

                    return (
                      <td key={column.field ?? "pdf"} className={`px-4 py-3 align-top ${column.required && empty ? "bg-amber-50" : ""}`}>
                        <EvidenceCell
                          petitionId={petitionId}
                          row={row}
                          field={column.field}
                          expectedKind={column.kind}
                          evidenceTags={evidenceTags.length > 0 ? evidenceTags : [row.criterionKey]}
                          onRowChange={(saved) => onRowsChange(rows.map((entry) => (entry.id === saved.id ? saved : entry)))}
                          emptyLabel={column.required ? "Add PDF (recommended)" : "Add PDF"}
                          chooserTitle={column.label === "PDF" ? "Add the PDF" : column.label}
                          missingNote={!column.field && row.values.fulltext === "not_open_access" ? "No downloadable PDF: get it from PubMed" : undefined}
                          missingHref={!column.field && row.values.pmid ? `https://pubmed.ncbi.nlm.nih.gov/${row.values.pmid}/` : undefined}
                        />
                      </td>
                    );
                  })}
                  <td className="sticky right-0 whitespace-nowrap bg-white px-2 py-3 text-right align-top shadow-[-6px_0_8px_-6px_rgba(0,0,0,0.12)]">
                    <RowActions
                      busy={busy}
                      onEdit={() => {
                        setDraft({});
                        setEditing(row.id);
                      }}
                      onDelete={() => {
                        if (window.confirm("Delete this row? This cannot be undone.")) void remove(row);
                      }}
                    />
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {error ? <p className="text-sm text-red-600">{error}</p> : null}

      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-stone-200 pt-5">
        <button type="button" className="btn-ghost" onClick={onAddMore} disabled={confirming}>
          + Add more entries
        </button>
        <div className="flex items-center gap-3">
          {missingRows > 0 ? (
            <p className="text-sm text-amber-800">
              {missingRows} row{missingRows === 1 ? "" : "s"} still incomplete (you can finish {missingRows === 1 ? "it" : "them"} later)
            </p>
          ) : null}
          <button type="button" className="btn-primary px-5" disabled={confirming || rows.length === 0} onClick={onConfirm}>
            {confirming ? "Saving…" : confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
