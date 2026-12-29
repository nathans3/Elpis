"use client";

import { useMemo, useRef, useState } from "react";
import { useI18n } from "@/lib/i18n/context";
import { api, ApiError } from "@/lib/api/client";
import type { EvidenceItem } from "@/lib/types";
import type { FieldOption, FieldType } from "@/lib/criteria/schema";
import { PDF_MIME } from "@/lib/validation/pdf";
import { DOC_KIND_LABEL, expectedKindFor, type DocKind } from "@/lib/documents/kinds";
import type { DocReading } from "@/lib/documents/read";
import { EvidenceField } from "@/components/evidence/EvidenceField";
import { openEvidence } from "@/components/evidence/open";

/** The bits of a table or input field schema a form control needs. */
export interface FieldLike {
  id: string;
  labelKey: string;
  type: FieldType;
  required: boolean;
  hintKey?: string;
  options?: FieldOption[];
  evidenceTag?: string;
}

/**
 * One form control for any field type (text, textarea, select, boolean, date,
 * evidence slot, ...). Shared by the table editor, the inputs editor and the
 * onboarding wizard so every form behaves the same way.
 */
export function FieldInput({
  id,
  field,
  value,
  onChange,
  petitionId,
  evidence,
  evidenceTags,
  onEvidenceUploaded,
  onDocumentRead,
  publicationOptions,
}: {
  id: string;
  field: FieldLike;
  value: string;
  onChange: (value: string) => void;
  petitionId: string;
  evidence: EvidenceItem[];
  /** Tags stored on a PDF uploaded through an evidence slot. */
  evidenceTags?: string[];
  onEvidenceUploaded?: (item: EvidenceItem) => void;
  /** Called with what Elpis read from a PDF uploaded into an evidence slot. */
  onDocumentRead?: (reading: DocReading) => void;
  publicationOptions?: { value: string; label: string }[];
}) {
  const inputMode =
    field.type === "year" || field.type === "number" || field.type === "pmid" ? "numeric" : undefined;

  switch (field.type) {
    case "textarea":
      return (
        <textarea id={id} className="input min-h-[72px]" value={value} onChange={(e) => onChange(e.target.value)} />
      );
    case "select":
      return (
        <select id={id} className="input" value={value} onChange={(e) => onChange(e.target.value)}>
          {(field.options ?? []).some((option) => option.value === "") ? null : <option value="">—</option>}
          {/* A saved value that is not one of the options is kept, not shown as blank. */}
          {value && !(field.options ?? []).some((option) => option.value === value) ? <option value={value}>{value}</option> : null}
          {(field.options ?? []).map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
      );
    case "publication":
      return (
        <select id={id} className="input" value={value} onChange={(e) => onChange(e.target.value)}>
          <option value="">—</option>
          {(publicationOptions ?? []).map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
      );
    case "boolean":
      return (
        <label className="flex items-center gap-2 text-sm text-ink-soft">
          <input
            id={id}
            type="checkbox"
            className="h-4 w-4"
            checked={value === "yes"}
            onChange={(e) => onChange(e.target.checked ? "yes" : "")}
          />
          Yes
        </label>
      );
    case "date":
      return <input id={id} type="date" className="input max-w-[14rem]" value={value} onChange={(e) => onChange(e.target.value)} />;
    case "email":
      return <input id={id} type="email" className="input" value={value} onChange={(e) => onChange(e.target.value)} />;
    case "image":
      return <ImageSlot id={id} petitionId={petitionId} value={value} onChange={onChange} />;
    case "evidence":
      return (
        <EvidenceSlot
          id={id}
          petitionId={petitionId}
          evidence={evidence}
          value={value}
          onChange={onChange}
          tags={evidenceTags ?? (field.evidenceTag ? [field.evidenceTag] : [])}
          onUploaded={onEvidenceUploaded}
          onRead={onDocumentRead}
        />
      );
    default:
      return (
        <input id={id} className="input" inputMode={inputMode} value={value} onChange={(e) => onChange(e.target.value)} />
      );
  }
}

/** Upload a PNG/JPEG figure screenshot; shows a thumbnail once stored. */
export function ImageSlot({
  id,
  petitionId,
  value,
  onChange,
}: {
  id: string;
  petitionId: string;
  value: string;
  onChange: (value: string) => void;
}) {
  const { t } = useI18n();
  const inputRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const upload = async (file: File) => {
    setError(null);

    if (!["image/png", "image/jpeg"].includes(file.type)) {
      setError("Please choose a PNG or JPEG image.");

      return;
    }

    setBusy(true);

    try {
      const stored = await api.uploadFigure(petitionId, file);
      onChange(stored.storagePath);
    } catch (err) {
      const code = err instanceof ApiError ? err.code : "";
      setError(
        code === "too_large"
          ? "The image is larger than 10 MB."
          : code === "bad_signature" || code === "wrong_type"
            ? "This file is not a valid PNG or JPEG image."
            : code === "too_many_pixels"
              ? "The image is too large in pixels; please resize it."
              : "Upload failed.",
      );
    } finally {
      setBusy(false);

      if (inputRef.current) {
        inputRef.current.value = "";
      }
    }
  };

  return (
    <div className="space-y-2">
      {value ? (
        // eslint-disable-next-line @next/next/no-img-element -- private, authenticated image route
        <img
          src={api.figureUrl(petitionId, value)}
          alt="Uploaded figure"
          className="max-h-40 rounded border border-stone-200 bg-white object-contain"
        />
      ) : null}
      <div className="flex flex-wrap items-center gap-2">
        <input
          id={id}
          ref={inputRef}
          type="file"
          accept="image/png,image/jpeg"
          className="hidden"
          onChange={(e) => {
            const file = e.target.files?.[0];

            if (file) {
              void upload(file);
            }
          }}
        />
        <button type="button" className="btn-secondary px-3 py-1.5 text-xs" onClick={() => inputRef.current?.click()} disabled={busy}>
          {busy ? t("common.loading") : value ? "Replace image" : "Upload PNG or JPEG"}
        </button>
        {value ? (
          <button type="button" className="text-xs text-ink-faint underline" onClick={() => onChange("")}>
            Remove
          </button>
        ) : null}
      </div>
      {error ? <p className="text-xs text-red-600">{error}</p> : null}
    </div>
  );
}

export { openEvidence };

/** One PDF for a slot: "+ Add PDF" opens the chooser (upload new or pick from the library). */
export function EvidenceSlot({
  id,
  petitionId,
  evidence,
  value,
  onChange,
  tags,
  onUploaded,
  onRead,
  expectedKind,
  label,
  required,
}: {
  id: string;
  petitionId: string;
  evidence: EvidenceItem[];
  value: string;
  onChange: (value: string) => void;
  tags: string[];
  onUploaded?: (item: EvidenceItem) => void;
  onRead?: (reading: DocReading) => void;
  /** The kind of document this slot expects; defaults from its tag. */
  expectedKind?: DocKind | null;
  /** What the PDF is for (popup title). */
  label?: string;
  required?: boolean;
}) {
  const expected = expectedKind === undefined ? expectedKindFor(tags.find((tag) => tag.includes(":"))) : expectedKind;
  const title = label ?? (expected ? `Add ${DOC_KIND_LABEL[expected]} (PDF)` : "Add a PDF");

  return (
    <EvidenceField
      id={id}
      petitionId={petitionId}
      value={value}
      onChange={onChange}
      label={title.charAt(0).toUpperCase() + title.slice(1)}
      expectedKind={expected}
      tags={tags}
      evidence={evidence}
      onUploaded={onUploaded}
      onRead={onRead}
      required={required}
    />
  );
}
