"use client";

import { useEffect, useRef, useState } from "react";
import { useI18n } from "@/lib/i18n/context";
import { api, ApiError } from "@/lib/api/client";
import type { TableSchema } from "@/lib/criteria/schema";
import type { DocKind } from "@/lib/documents/kinds";
import type { DocReading } from "@/lib/documents/read";
import type { EvidenceItem, EvidenceRow } from "@/lib/types";
import { EvidenceSlot, FieldInput } from "./FieldInput";

interface Entry {
  key: string;
  row: EvidenceRow | null;
  values: Record<string, string>;
  evidenceId: string;
  dirty: boolean;
}

const toEntry = (row: EvidenceRow): Entry => ({
  key: row.id,
  row,
  values: { ...row.values },
  evidenceId: row.evidenceItemIds[0] ?? "",
  dirty: false,
});

/**
 * A short, repeatable list of documents with a few facts each (recommendation
 * letters, previous USCIS decisions): upload the PDF first and Elpis fills
 * what it can read from it, marked "From the document"; the user checks and
 * saves each entry. Used in the setup and in Your record.
 */
export function RecordRowsEditor({
  petitionId,
  criterionKey,
  table,
  initialRows,
  evidence,
  onEvidence,
  onRowsChange,
  expectedKind,
  fromReading,
  itemLabel,
  addLabel,
  suggestions,
  suggestionLabel = "Suggested",
  startWithOne = false,
}: {
  petitionId: string;
  criterionKey: string;
  table: TableSchema;
  initialRows: EvidenceRow[];
  evidence: EvidenceItem[];
  onEvidence?: (item: EvidenceItem) => void;
  onRowsChange?: (rows: EvidenceRow[]) => void;
  expectedKind: DocKind;
  /** Values read from the uploaded document, by field id. */
  fromReading: (reading: DocReading) => Record<string, string>;
  itemLabel: string;
  addLabel: string;
  /** Draft entries to offer (e.g. references read from the CV); added once each, unsaved. */
  suggestions?: Record<string, string>[];
  suggestionLabel?: string;
  /** Show one empty entry when there are none, so the upload is right there. */
  startWithOne?: boolean;
}) {
  const { t } = useI18n();
  const nextKey = () => `new-${Math.random().toString(36).slice(2, 9)}`;
  const [entries, setEntries] = useState<Entry[]>(() => {
    const saved = [...initialRows].sort((a, b) => a.rowIndex - b.rowIndex).map(toEntry);

    return saved.length === 0 && startWithOne ? [{ key: nextKey(), row: null, values: {}, evidenceId: "", dirty: false }] : saved;
  });
  const [suggested, setSuggested] = useState<string[]>([]);

  // Offer each suggestion once, unless an entry for the same person exists.
  useEffect(() => {
    if (!suggestions || suggestions.length === 0) return;

    const first = table.fields.find((field) => !field.hidden)?.id ?? "";
    const norm = (value: string) => value.toLowerCase().replace(/[^a-z]+/g, " ").trim();

    setEntries((current) => {
      const have = new Set(current.map((entry) => norm(entry.values[first] ?? "")).filter(Boolean));
      const blank = current.filter((entry) => !entry.row && !entry.evidenceId && Object.values(entry.values).every((value) => !value?.trim()));
      const kept = current.filter((entry) => !blank.includes(entry));
      const added: Entry[] = [];

      for (const values of suggestions) {
        const name = norm(values[first] ?? "");

        if (!name || have.has(name)) continue;

        have.add(name);
        const filled = Object.keys(values).filter((field) => values[field]?.trim());
        added.push({ key: nextKey(), row: null, values: { ...values, autofilled: filled.join(",") }, evidenceId: "", dirty: true });
      }

      if (added.length === 0) return current;

      setSuggested((keys) => [...keys, ...added.map((entry) => entry.key)]);

      return [...kept, ...added];
    });
  }, [suggestions, table.fields]);
  const latest = useRef(entries);
  latest.current = entries;
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const fields = table.fields.filter((field) => !field.hidden);

  const patch = (key: string, next: Partial<Entry>) =>
    setEntries((current) => current.map((entry) => (entry.key === key ? { ...entry, ...next, dirty: true } : entry)));

  const publish = (next: Entry[]) => onRowsChange?.(next.map((entry) => entry.row).filter((row): row is EvidenceRow => Boolean(row)));

  const save = async (entry: Entry) => {
    setBusy(entry.key);
    setError(null);

    try {
      const saved = await api.upsertRow(petitionId, {
        rowId: entry.row?.id,
        criterionKey,
        tableKey: table.key,
        values: entry.values,
        evidenceItemIds: entry.evidenceId ? [entry.evidenceId] : [],
      });
      const next = latest.current.map((item) => (item.key === entry.key ? toEntry(saved) : item));
      setEntries(next);
      publish(next);
    } catch (err) {
      setError(err instanceof ApiError ? err.code : "Could not save.");
    } finally {
      setBusy(null);
    }
  };

  const remove = async (entry: Entry) => {
    setBusy(entry.key);

    try {
      if (entry.row) {
        await api.deleteRow(petitionId, entry.row.id);
      }

      const next = latest.current.filter((item) => item.key !== entry.key);
      setEntries(next);
      publish(next);
    } catch {
      setError("Could not remove this entry.");
    } finally {
      setBusy(null);
    }
  };

  const fillFrom = (key: string, reading: DocReading) => {
    const read = fromReading(reading);

    setEntries((current) =>
      current.map((entry) => {
        if (entry.key !== key) return entry;

        const values = { ...entry.values };
        const filled: string[] = [];

        for (const [field, value] of Object.entries(read)) {
          if (value.trim() && !(values[field] ?? "").trim()) {
            values[field] = value.trim();
            filled.push(field);
          }
        }

        values.autofilled = [...new Set([...(values.autofilled ?? "").split(",").filter(Boolean), ...filled])].join(",");

        return { ...entry, values, dirty: true };
      }),
    );
  };

  return (
    <div className="space-y-3">
      {entries.map((entry, index) => {
        const autofilled = (entry.values.autofilled ?? "").split(",");
        const missingPdf = !entry.evidenceId;

        return (
          <div key={entry.key} className="rounded-[12px] border border-[color:var(--hairline)] bg-paper/60 p-4">
            <div className="mb-3 flex items-center justify-between gap-3">
              <p className="text-[13px] font-medium text-ink">
                {itemLabel} {index + 1}
                {suggested.includes(entry.key) && !entry.row ? <span className="badge ml-2 bg-sky-50 text-sky-800">{suggestionLabel}</span> : null}
                {!entry.row ? <span className="ml-2 text-ink-faint">· not saved yet</span> : entry.dirty ? <span className="ml-2 text-amber-700">· unsaved changes</span> : <span className="ml-2 text-emerald-700">· saved</span>}
              </p>
              <button type="button" className="text-xs text-ink-faint hover:text-red-600" disabled={busy === entry.key} onClick={() => void remove(entry)}>
                Remove
              </button>
            </div>

            <div className="space-y-3">
              <div>
                <p className="label">
                  {t(table.evidenceRule.descriptionKey)} <span className="text-red-500">*</span>
                </p>
                <EvidenceSlot
                  id={`${table.key}-${entry.key}-pdf`}
                  petitionId={petitionId}
                  evidence={evidence}
                  value={entry.evidenceId}
                  onChange={(id) => patch(entry.key, { evidenceId: id })}
                  tags={[criterionKey, `${criterionKey}:${table.key}`]}
                  expectedKind={expectedKind}
                  onUploaded={onEvidence}
                  onRead={(reading) => fillFrom(entry.key, reading)}
                />
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                {fields.map((field) => (
                  <div key={field.id} className={field.type === "textarea" ? "sm:col-span-2" : undefined}>
                    <label className="label" htmlFor={`${table.key}-${entry.key}-${field.id}`}>
                      {t(field.labelKey)}
                      {field.required ? <span className="ml-0.5 text-red-500">*</span> : null}
                      {autofilled.includes(field.id) ? <span className="badge ml-2 bg-sky-50 text-sky-800">From the document</span> : null}
                    </label>
                    <FieldInput
                      id={`${table.key}-${entry.key}-${field.id}`}
                      field={field}
                      value={entry.values[field.id] ?? ""}
                      onChange={(value) =>
                        patch(entry.key, {
                          values: {
                            ...entry.values,
                            [field.id]: value,
                            autofilled: autofilled.filter((id) => id && id !== field.id).join(","),
                          },
                        })
                      }
                      petitionId={petitionId}
                      evidence={evidence}
                    />
                    {field.hintKey ? <p className="mt-1 text-xs text-ink-faint">{t(field.hintKey)}</p> : null}
                  </div>
                ))}
              </div>
              <div className="flex items-center justify-end gap-3">
                {missingPdf ? <span className="text-xs text-amber-700">Attach the PDF first.</span> : null}
                <button
                  type="button"
                  className="btn-secondary px-4 py-1.5 text-sm"
                  disabled={busy === entry.key || missingPdf || !entry.dirty || fields.some((field) => field.required && !(entry.values[field.id] ?? "").trim())}
                  onClick={() => void save(entry)}
                >
                  {busy === entry.key ? t("common.loading") : entry.row ? "Save changes" : "Save"}
                </button>
              </div>
            </div>
          </div>
        );
      })}

      <button
        type="button"
        className="flex w-full items-center justify-center gap-2 rounded-[12px] border border-dashed border-[color:var(--hairline-strong)] py-3 text-sm font-medium text-brand-700 transition hover:border-brand-500"
        onClick={() => setEntries((current) => [...current, { key: nextKey(), row: null, values: {}, evidenceId: "", dirty: false }])}
      >
        + {addLabel}
      </button>
      {error ? <p className="text-xs text-red-600">{error}</p> : null}
    </div>
  );
}
