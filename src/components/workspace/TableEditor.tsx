"use client";

import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import { useI18n } from "@/lib/i18n/context";
import { InfoTip } from "@/components/InfoTip";
import { reviewState } from "@/lib/records/review";
import { api, ApiError } from "@/lib/api/client";
import { validateRow } from "@/lib/validation/schemas";
import { needsInput, publicationIndex } from "@/lib/pipeline/views";
import { FieldInput } from "./FieldInput";
import type { EvidenceItem, EvidenceRow } from "@/lib/types";
import type { TableSchema } from "@/lib/criteria/schema";
import { EvidenceField } from "@/components/evidence/EvidenceField";
import { EvidenceCell } from "./EvidenceCell";
import { expectedKindFor } from "@/lib/documents/kinds";
import { authorRoleLabel } from "@/lib/pipeline/author-role";
import { valuesFromReading } from "@/lib/documents/apply";

/**
 * Editable table for one criterion table. Bookkeeping fields (provenance,
 * confidence, ...) are hidden; rows the pipeline could not fully confirm show
 * their blank cells highlighted so the user knows exactly what to fill in.
 */
export function TableEditor({
  petitionId,
  criterionKey,
  table,
  rows,
  evidence,
  publications = [],
  onChanged,
  onEvidenceUploaded,
  review,
  onReviewChanged,
  onlyFields,
}: {
  petitionId: string;
  criterionKey: string;
  table: TableSchema;
  rows: EvidenceRow[];
  evidence: EvidenceItem[];
  /** Publications table rows, for tables that reference a "Pub No.". */
  publications?: EvidenceRow[];
  onChanged: (tableKey: string) => void;
  /** Called after a PDF is uploaded through an evidence slot. */
  onEvidenceUploaded?: () => void;
  /** Per-table confirmations ("I read this table and it is right"). */
  review?: Record<string, string>;
  onReviewChanged?: (review: Record<string, string>) => void;
  /** Show only these columns (e.g. the FCR part of the metrics table). */
  onlyFields?: string[];
}) {
  const { t } = useI18n();
  const [values, setValues] = useState<Record<string, string>>({});
  const [links, setLinks] = useState<string[]>([]);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [adding, setAdding] = useState(false);
  const formRef = useRef<HTMLDivElement>(null);

  // Bring the form into view (and focus it) when a row is opened for editing.
  useEffect(() => {
    if (!editingId && !adding) return;

    const node = formRef.current;

    node?.scrollIntoView({ behavior: "smooth", block: "nearest" });
    node?.querySelector<HTMLElement>("input, textarea, select")?.focus({ preventScroll: true });
  }, [editingId, adding]);

  const fields = table.fields.filter((field) => !field.hidden && (!onlyFields || onlyFields.includes(field.id)));
  const pubIndex = useMemo(() => publicationIndex(publications), [publications]);
  const hasPubRef = fields.some((field) => field.type === "publication");
  const evidenceTitles = useMemo(() => new Map(evidence.filter((item) => item.deletedAt === null).map((item) => [item.id, item.title])), [evidence]);
  // Profile tables keep their exhibits in named slots, not a row-level list;
  // so do reviews (completion and invitation PDFs).
  const rowEvidence = table.evidenceRule.descriptionKey !== "evidence.none" && !fields.some((field) => field.type === "evidence" && field.required);
  const rowChanged = () => {
    onEvidenceUploaded?.();
    onChanged(table.key);
  };

  const orderedRows = useMemo(() => {
    if (!hasPubRef) {
      return [...rows].sort((a, b) => a.rowIndex - b.rowIndex);
    }

    return [...rows].sort((a, b) => {
      const pa = pubIndex.get(a.values.pub_row_id ?? "")?.number ?? Number.MAX_SAFE_INTEGER;
      const pb = pubIndex.get(b.values.pub_row_id ?? "")?.number ?? Number.MAX_SAFE_INTEGER;

      if (pa !== pb) {
        return pa - pb;
      }

      const posA = Number(a.values.position || Number.MAX_SAFE_INTEGER);
      const posB = Number(b.values.position || Number.MAX_SAFE_INTEGER);

      return posA !== posB ? posA - posB : a.rowIndex - b.rowIndex;
    });
  }, [hasPubRef, pubIndex, rows]);

  const reset = () => {
    setAdding(false);
    setValues({});
    setLinks([]);
    setEditingId(null);
    setError(null);
  };

  const startEdit = (row: EvidenceRow) => {
    setAdding(false);
    setEditingId(row.id);
    // Keep hidden bookkeeping values so nothing is lost on save.
    setValues({ ...row.values });
    setLinks(row.evidenceItemIds);
    setError(null);
  };

  const save = async () => {
    setError(null);
    const payload = { ...values };

    // A user-added derived row inherits the PMID of the publication it cites.
    if (hasPubRef && payload.pub_row_id) {
      payload.pmid = pubIndex.get(payload.pub_row_id)?.pmid ?? payload.pmid ?? "";
    }

    const check = validateRow(criterionKey, table.key, payload, links, { pdfsOptional: true });

    if (!check.ok) {
      setError(readableErrors(check.errors));

      return;
    }

    setBusy(true);

    try {
      await api.upsertRow(petitionId, {
        rowId: editingId ?? undefined,
        criterionKey,
        tableKey: table.key,
        values: payload,
        evidenceItemIds: links,
      });
      reset();
      onChanged(table.key);
    } catch (err) {
      setError(err instanceof ApiError ? readableErrors((err.message || err.code).split(",")) : "Could not save this row.");
    } finally {
      setBusy(false);
    }
  };

  /** "required:year" -> "Year is required." */
  const readableErrors = (errors: string[]) =>
    errors
      .map((entry) => {
        const [code, fieldId] = entry.split(":");
        const label = fieldId ? t(table.fields.find((field) => field.id === fieldId)?.labelKey ?? fieldId) : "";

        switch (code) {
          case "required":
            return `${label} is required.`;
          case "invalid_year":
            return `${label}: enter a 4-digit year.`;
          case "missing_evidence":
            return "Add the PDF for this row.";
          case "evidence_not_found":
            return "That PDF is no longer in your Evidence library.";
          default:
            return label ? `${label}: ${code?.replace(/_/g, " ")}.` : (code ?? "").replace(/_/g, " ");
        }
      })
      .join(" ");

  const removeRow = async (rowId: string) => {
    setBusy(true);

    try {
      await api.deleteRow(petitionId, rowId);

      if (editingId === rowId) {
        reset();
      }

      onChanged(table.key);
    } finally {
      setBusy(false);
    }
  };

  const display = (row: EvidenceRow, fieldId: string, type: string): string => {
    const raw = row.values[fieldId] ?? "";

    if (type === "publication") {
      const pub = pubIndex.get(raw);

      return pub ? `${pub.number}` : "—";
    }

    if (type === "evidence") {
      // Exhibit numbers are assigned by the letter; tables show the document.
      const title = evidenceTitles.get(raw);

      return raw ? (title ? `📎 ${title.length > 40 ? `${title.slice(0, 39)}…` : title}` : "missing") : "";
    }

    if (type === "boolean") {
      return raw === "yes" ? "Yes" : "";
    }

    if (type === "image") {
      return raw ? "✓ Image" : "";
    }

    if (type === "select" && fieldId === "author_role") {
      return authorRoleLabel(raw, Number(row.values.author_position) || undefined, Number(row.values.author_count) || undefined) || raw;
    }

    if (type === "select") {
      const option = table.fields.find((field) => field.id === fieldId)?.options?.find((entry) => entry.value === raw);

      return option?.label ?? raw;
    }

    return raw;
  };

  const flaggedCount = rows.filter((row) => needsInput(row).length > 0).length;
  const requiredFields = fields.filter((field) => field.required).map((field) => field.id);
  const reviewInfo = onReviewChanged ? reviewState(review, table.key, rows, requiredFields) : null;
  const confirm = async () => {
    setBusy(true);

    try {
      onReviewChanged?.(await api.confirmTable(petitionId, table.key, rows));
    } catch {
      setError("Could not save your confirmation. Please try again.");
    } finally {
      setBusy(false);
    }
  };

  /** The row form: under the row being edited, or at the bottom when adding. */
  const form = (
        <div className="space-y-3 rounded-lg bg-slate-50 p-3">
          {editingId && values.note ? (
            <p className="text-xs text-amber-800">{values.note}</p>
          ) : null}
          <div className="grid gap-3 sm:grid-cols-2">
            {fields.map((field) => {
              const id = `${table.key}-${field.id}`;
              const value = values[field.id] ?? "";
              const onChange = (next: string) => setValues({ ...values, [field.id]: next });

              return (
                <div key={field.id}>
                  <label className="label text-xs" htmlFor={id}>
                    {t(field.labelKey)}
                    {field.required ? " *" : ""}
                  </label>
                  <FieldInput
                    id={id}
                    field={field}
                    value={value}
                    onChange={onChange}
                    petitionId={petitionId}
                    evidence={evidence}
                    evidenceTags={[criterionKey, `${criterionKey}:${table.key}`]}
                    onEvidenceUploaded={() => onEvidenceUploaded?.()}
                    onDocumentRead={(reading) => setValues((current) => valuesFromReading(table.key, { ...current, [field.id]: current[field.id] ?? "" }, reading))}
                    publicationOptions={[...pubIndex.values()].map((pub) => ({
                      value: pub.rowId,
                      label: `${pub.number} — ${pub.journal} (${pub.year})`,
                    }))}
                  />
                  {field.hintKey ? (
                    <p className="mt-1 text-xs text-ink-faint">{t(field.hintKey)}</p>
                  ) : null}
                </div>
              );
            })}
          </div>

          {rowEvidence ? (
            <div>
              <p className="label text-xs">{t(table.evidenceRule.descriptionKey)}</p>
              <EvidenceField
                petitionId={petitionId}
                value={links[0] ?? ""}
                onChange={(id) => setLinks(id ? [id, ...links.slice(1).filter((entry) => entry !== id)] : links.slice(1))}
                label={t(table.evidenceRule.descriptionKey)}
                expectedKind={expectedKindFor(table.key)}
                tags={[criterionKey, `${criterionKey}:${table.key}`]}
                evidence={evidence}
                onUploaded={() => onEvidenceUploaded?.()}
              />
            </div>
          ) : null}

          {error ? <p className="text-sm text-red-600">{error}</p> : null}

          <div className="flex items-center gap-2">
            <button type="button" className="btn-secondary" onClick={save} disabled={busy}>
              {editingId ? t("common.save") : t("workspace.addRow")}
            </button>
            <button type="button" className="btn-ghost" onClick={reset} disabled={busy}>
              {t("common.cancel")}
            </button>
          </div>
        </div>
  );

  return (
    <div className="card p-4">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h4 className="flex items-center gap-1.5 font-medium text-ink">
          {t(table.captionKey)}
          {t(`help.table.${table.key}`) !== `help.table.${table.key}` ? <InfoTip text={t(`help.table.${table.key}`)} /> : null}
        </h4>
        <div className="flex items-center gap-2">
          {flaggedCount > 0 ? (
            <span className="badge bg-amber-50 text-amber-800">
              {flaggedCount} · {t("pipeline.needsInput")}
            </span>
          ) : null}
          {rows.length > 0 ? (
            <span className="text-xs text-ink-faint">
              {rows.length} {rows.length === 1 ? "row" : "rows"}
            </span>
          ) : null}
          {reviewInfo && reviewInfo.state !== "empty" ? (
            reviewInfo.state === "confirmed" ? (
              <span className="badge bg-emerald-50 text-emerald-800" title={`Confirmed ${reviewInfo.confirmedAt.slice(0, 10)}`}>
                ✓ Checked
              </span>
            ) : reviewInfo.state === "needs_input" ? (
              <span className="badge bg-amber-50 text-amber-800">Fill amber cells to confirm</span>
            ) : (
              <button
                type="button"
                className="badge bg-brand-600 text-white hover:bg-brand-700 disabled:opacity-60"
                disabled={busy}
                onClick={() => void confirm()}
                title="Read every row, then confirm the table is right"
              >
                {reviewInfo.state === "changed" ? "Changed — confirm again" : "I checked this table ✓"}
              </button>
            )
          ) : null}
        </div>
      </div>

      {orderedRows.length > 0 ? (
        <div className="mb-4 overflow-x-auto">
          <table className="w-full border-collapse text-sm">
            <thead>
              <tr>
                {fields.map((field) => (
                  <th
                    key={field.id}
                    className="border-b border-slate-200 px-2 py-1 text-left text-xs font-medium text-ink-faint"
                  >
                    {t(field.labelKey)}
                  </th>
                ))}
                <th className="border-b border-slate-200 px-2 py-1 text-left text-xs font-medium text-ink-faint">
                  {rowEvidence ? t("common.evidence") : ""}
                </th>
                <th className="sticky right-0 border-b border-slate-200 bg-white px-2 py-1 text-right text-xs font-medium text-ink-faint shadow-[-6px_0_8px_-6px_rgba(0,0,0,0.12)]">
                  Actions
                </th>
              </tr>
            </thead>
            <tbody>
              {orderedRows.map((row) => {
                const missing = new Set(needsInput(row));

                return (
                  <Fragment key={row.id}>
                  <tr
                    className={editingId === row.id ? "bg-brand-50/60" : undefined}
                    title={row.values.note || undefined}
                  >
                    {fields.map((field) => {
                      const flagged = missing.has(field.id);
                      const value = display(row, field.id, field.type);

                      return (
                        <td
                          key={field.id}
                          className={[
                            "max-w-[22rem] border-b border-slate-100 px-2 py-1 align-top",
                            flagged ? "bg-amber-50 text-amber-900" : "",
                          ].join(" ")}
                        >
                          {field.type === "evidence" ? (
                            <EvidenceCell
                              petitionId={petitionId}
                              row={row}
                              field={field.id}
                              expectedKind={expectedKindFor(`${table.key}:${field.id}`) ?? expectedKindFor(table.key)}
                              evidenceTags={[criterionKey, `${criterionKey}:${table.key}`]}
                              evidence={evidence}
                              onRowChange={rowChanged}
                              emptyLabel={field.required ? "Add PDF (recommended)" : "Add PDF"}
                              chooserTitle={t(field.labelKey)}
                            />
                          ) : flagged && !value ? (
                            <span className="text-xs font-semibold">{t("pipeline.needsInput")}</span>
                          ) : value.length > 140 ? (
                            // Long text is clamped to 3 lines; the whole text shows on hover.
                            <span className="line-clamp-3" title={value}>
                              {value}
                            </span>
                          ) : (
                            value
                          )}
                          {table.key === "editorial_boards" && field.id === "journal" ? (
                            <BoardStatus values={row.values} hasEvidence={row.evidenceItemIds.length > 0} />
                          ) : null}
                          {field.id === "author" && row.values.is_client === "yes" ? (
                            <span className="badge ml-1 bg-slate-100 text-ink-faint">
                              {t("fields.is_client")}
                            </span>
                          ) : null}
                        </td>
                      );
                    })}
                    <td className="border-b border-slate-100 px-2 py-1 align-top text-xs text-ink-faint">
                      {rowEvidence ? (
                        <EvidenceCell
                          petitionId={petitionId}
                          row={row}
                          expectedKind={expectedKindFor(table.key)}
                          evidenceTags={[criterionKey]}
                          evidence={evidence}
                          onRowChange={rowChanged}
                          missingNote={table.key === "publications" && row.values.fulltext === "not_open_access" ? "No downloadable PDF: get it from PubMed" : undefined}
                          chooserTitle={t(table.evidenceRule.descriptionKey)}
                          missingHref={table.key === "publications" && row.values.pmid ? `https://pubmed.ncbi.nlm.nih.gov/${row.values.pmid}/` : undefined}
                        />
                      ) : null}
                      {row.values.source === "pubmed" ? (
                        <span className="badge ml-1 bg-sky-50 text-sky-800">PubMed</span>
                      ) : null}
                      {row.values.verification ? (
                        <VerificationBadge status={row.values.verification} note={row.values.verification_note} />
                      ) : null}
                      {table.fields
                        .filter((field) => field.quote && row.values[`${field.id}_verification`])
                        .map((field) => (
                          <VerificationBadge
                            key={field.id}
                            status={row.values[`${field.id}_verification`]!}
                            note={row.values[`${field.id}_verification_note`]}
                          />
                        ))}
                    </td>
                    <td
                      className={`sticky right-0 whitespace-nowrap border-b border-slate-100 px-2 py-1 text-right align-top shadow-[-6px_0_8px_-6px_rgba(0,0,0,0.12)] ${
                        editingId === row.id ? "bg-brand-50" : "bg-white"
                      }`}
                    >
                      <RowActions
                        busy={busy}
                        onEdit={() => startEdit(row)}
                        onDelete={() => {
                          if (window.confirm("Delete this row? This cannot be undone.")) void removeRow(row.id);
                        }}
                        editLabel={t("common.edit")}
                        deleteLabel={t("common.delete")}
                      />
                    </td>
                  </tr>
                  {editingId === row.id ? (
                    <tr>
                      <td colSpan={fields.length + 2} className="border-b border-slate-100 p-2">
                        <div ref={formRef}>
                          <p className="mb-2 text-xs font-semibold text-ink">Editing row {orderedRows.indexOf(row) + 1}</p>
                          {form}
                        </div>
                      </td>
                    </tr>
                  ) : null}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : null}

      {editingId ? null : adding ? (
        <div ref={formRef}>{form}</div>
      ) : (
        <button
          type="button"
          className="mt-1 w-full rounded-lg border border-dashed border-[color:var(--hairline-strong)] py-2 text-sm font-medium text-brand-700 hover:border-brand-500"
          onClick={() => {
            reset();
            setAdding(true);
          }}
        >
          + {t("workspace.addRow")}
        </button>
      )}
    </div>
  );
}

const VERIFICATION_STYLE: Record<string, { label: string; className: string }> = {
  verified: { label: "Verified in PDF", className: "bg-emerald-50 text-emerald-800" },
  not_found: { label: "Not found in PDF", className: "bg-red-50 text-red-700" },
  unreadable: { label: "Check by eye", className: "bg-amber-50 text-amber-800" },
  pending: { label: "Not checked", className: "bg-slate-100 text-ink-faint" },
};

function VerificationBadge({ status, note }: { status: string; note?: string }) {
  const style = VERIFICATION_STYLE[status] ?? VERIFICATION_STYLE.pending!;

  return (
    <span className={`badge ml-1 ${style.className}`} title={note || undefined}>
      {style.label}
    </span>
  );
}

/** Under each board journal: what Elpis found (or what the user should add). */
function BoardStatus({ values, hasEvidence }: { values: Record<string, string>; hasEvidence: boolean }) {
  const role = values.role?.trim() || "Editorial Board";

  if (values.found_by === "elpis" && hasEvidence) {
    return (
      <p className="mt-0.5 text-xs text-emerald-700">
        ✓ Found you on its {role} page
        {values.board_page_url ? (
          <>
            {" "}
            (
            <a href={values.board_page_url} target="_blank" rel="noreferrer" className="underline">
              source
            </a>
            )
          </>
        ) : null}
      </p>
    );
  }

  if (hasEvidence) {
    return <p className="mt-0.5 text-xs text-emerald-700">✓ Your evidence is attached{values.role ? ` (${role})` : ""}</p>;
  }

  if (values.board_status === "not_found") {
    return (
      <p className="mt-0.5 text-xs text-amber-700" title={values.board_note || undefined}>
        Couldn&apos;t confirm you on its board page online. Add your appointment email in the PDF column.
      </p>
    );
  }

  return <p className="mt-0.5 text-xs text-ink-faint">Elpis will look for the journal&apos;s board page when this section runs.</p>;
}

/** Edit and Delete for one row: always visible (sticky column), clearly styled. */
export function RowActions({
  busy,
  onEdit,
  onDelete,
  editLabel = "Edit",
  deleteLabel = "Delete",
}: {
  busy?: boolean;
  onEdit: () => void;
  onDelete: () => void;
  editLabel?: string;
  deleteLabel?: string;
}) {
  return (
    <span className="inline-flex items-center gap-1.5">
      <button
        type="button"
        className="inline-flex items-center gap-1 rounded-md border border-[color:var(--hairline-strong)] bg-white px-2 py-1 text-xs font-medium text-ink hover:border-brand-500 hover:text-brand-700 disabled:opacity-50"
        onClick={onEdit}
        disabled={busy}
      >
        <svg aria-hidden className="h-3.5 w-3.5" viewBox="0 0 20 20" fill="currentColor">
          <path d="M13.6 3.3a1.5 1.5 0 0 1 2.1 0l1 1a1.5 1.5 0 0 1 0 2.1l-8.9 8.9-3.4.9.9-3.4 8.3-9.5Z" />
        </svg>
        {editLabel}
      </button>
      <button
        type="button"
        className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium text-red-600 hover:bg-red-50 disabled:opacity-50"
        onClick={onDelete}
        disabled={busy}
      >
        <svg aria-hidden className="h-3.5 w-3.5" viewBox="0 0 20 20" fill="currentColor">
          <path fillRule="evenodd" d="M8 2a1 1 0 0 0-1 1v1H4a1 1 0 0 0 0 2h.3l.8 10.1A2 2 0 0 0 7.1 18h5.8a2 2 0 0 0 2-1.9L15.7 6h.3a1 1 0 1 0 0-2h-3V3a1 1 0 0 0-1-1H8Zm1 2h2V4H9v0Z" clipRule="evenodd" />
        </svg>
        {deleteLabel}
      </button>
    </span>
  );
}
