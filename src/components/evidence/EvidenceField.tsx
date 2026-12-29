"use client";

import { useState } from "react";
import type { DocCheck, DocKind } from "@/lib/documents/kinds";
import type { DocReading } from "@/lib/documents/read";
import type { EvidenceItem } from "@/lib/types";
import { DocCheckNote } from "@/components/DocCheckNote";
import { openEvidence } from "./open";
import { EvidenceChooser } from "./EvidenceChooser";

/**
 * One attached PDF: empty shows "+ Add PDF" (opens the chooser: upload new or
 * pick from the library); filled shows the document (click to open it) with
 * Replace and Remove.
 */
export function EvidenceField({
  id,
  petitionId,
  value,
  onChange,
  label,
  hint,
  expectedKind = null,
  tags,
  evidence,
  onUploaded,
  onRead,
  onChosenItem,
  required = false,
  compact = false,
  disabled = false,
}: {
  id?: string;
  petitionId: string;
  value: string;
  onChange: (value: string) => void;
  /** What the PDF is for, shown as the popup title. */
  label: string;
  hint?: string;
  expectedKind?: DocKind | null;
  tags: string[];
  /** Known documents (for the title of the attached one). */
  evidence?: EvidenceItem[];
  onUploaded?: (item: EvidenceItem) => void;
  onRead?: (reading: DocReading) => void;
  /** Called with every chosen document (upload or library) and what was read from a new upload. */
  onChosenItem?: (item: EvidenceItem, reading: DocReading | null) => void;
  required?: boolean;
  /** Small inline version for table cells. */
  compact?: boolean;
  disabled?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [check, setCheck] = useState<DocCheck | null>(null);
  const [chosen, setChosen] = useState<EvidenceItem | null>(null);
  const attached = value ? (evidence?.find((item) => item.id === value) ?? (chosen?.id === value ? chosen : null)) : null;
  const name = attached?.title ?? "PDF";

  return (
    <div className="space-y-1" id={id}>
      {value ? (
        <div className={`flex flex-wrap items-center gap-2 ${compact ? "" : "rounded-[10px] bg-brand-50/50 px-3 py-2 ring-1 ring-brand-100"}`}>
          <button
            type="button"
            className="inline-flex min-w-0 max-w-[18rem] items-center gap-1.5 text-left text-xs font-medium text-brand-700 hover:underline"
            onClick={() => void openEvidence(petitionId, value)}
            title="Open the PDF"
          >
            <span aria-hidden>📄</span>
            <span className="truncate">{name}</span>
          </button>
          <button type="button" className="text-xs text-ink-faint underline-offset-2 hover:text-ink hover:underline" onClick={() => setOpen(true)} disabled={disabled}>
            Replace
          </button>
          <button
            type="button"
            className="text-xs text-ink-faint hover:text-red-600"
            onClick={() => {
              setCheck(null);
              onChange("");
            }}
            disabled={disabled}
          >
            Remove
          </button>
        </div>
      ) : (
        <button
          type="button"
          className={`inline-flex items-center gap-1.5 rounded-md border border-dashed px-2.5 py-1.5 text-xs font-medium transition hover:border-brand-500 ${required ? "border-amber-300 bg-amber-50/60 text-amber-900" : "border-[color:var(--hairline-strong)] text-brand-700"}`}
          onClick={() => setOpen(true)}
          disabled={disabled}
        >
          + Add PDF{required ? " (recommended)" : ""}
        </button>
      )}
      {check && value ? <DocCheckNote check={check} onReplace={() => setOpen(true)} onKeep={() => setCheck(null)} /> : null}
      <EvidenceChooser
        open={open}
        onClose={() => setOpen(false)}
        petitionId={petitionId}
        title={label}
        hint={hint}
        expectedKind={expectedKind}
        tags={tags}
        onChosen={(item, reading) => {
          setChosen(item);
          setCheck(reading && reading.check.match !== "yes" ? reading.check : null);
          onChange(item.id);
          onChosenItem?.(item, reading);

          if (reading) {
            onUploaded?.(item);
            onRead?.(reading);
          }
        }}
      />
    </div>
  );
}
