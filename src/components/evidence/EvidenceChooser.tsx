"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { api, ApiError } from "@/lib/api/client";
import type { DocKind } from "@/lib/documents/kinds";
import type { DocReading } from "@/lib/documents/read";
import type { EvidenceItem } from "@/lib/types";

/**
 * The one way to attach a PDF anywhere in Elpis: a popup with
 *   "Upload new"          - a PDF from the computer, read and checked, then
 *                           filed in the Evidence library as an exhibit;
 *   "Choose from library" - any document already in the Evidence library.
 * The chosen document is returned to the caller.
 */
export function EvidenceChooser({
  open,
  onClose,
  petitionId,
  title,
  hint,
  expectedKind = null,
  tags,
  onChosen,
}: {
  open: boolean;
  onClose: () => void;
  petitionId: string;
  /** What the document is for, e.g. "Review completed (PDF)". */
  title: string;
  hint?: string;
  expectedKind?: DocKind | null;
  /** Tags stored on a new upload (section, so the library can group it). */
  tags: string[];
  onChosen: (item: EvidenceItem, reading: DocReading | null) => void;
}) {
  const [tab, setTab] = useState<"upload" | "library">("upload");
  const [library, setLibrary] = useState<EvidenceItem[] | null>(null);
  const [search, setSearch] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;

    setError(null);
    setSearch("");
    void api
      .listEvidence(petitionId)
      .then((items) => setLibrary(items.filter((item) => item.deletedAt === null)))
      .catch(() => setLibrary([]));
  }, [open, petitionId]);

  useEffect(() => {
    if (!open) return;

    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !busy) onClose();
    };

    window.addEventListener("keydown", onKey);

    return () => window.removeEventListener("keydown", onKey);
  }, [open, busy, onClose]);

  // Documents for the same part of the petition first, then the rest.
  const listed = useMemo(() => {
    const needle = search.trim().toLowerCase();
    const items = (library ?? []).filter((item) => !needle || item.title.toLowerCase().includes(needle));
    const related = (item: EvidenceItem) => (item.criterionKeys.some((tag) => tags.includes(tag)) ? 0 : 1);

    return [...items].sort((a, b) => related(a) - related(b) || b.orderIndex - a.orderIndex);
  }, [library, search, tags]);

  const upload = async (file: File) => {
    setError(null);

    if (file.type !== "application/pdf") {
      setError("Please choose a PDF file.");
      return;
    }

    setBusy(true);

    try {
      const item = await api.uploadEvidence(petitionId, file, file.name.replace(/\.pdf$/i, ""), tags, expectedKind);
      onChosen(item, item.reading ?? null);
      onClose();
    } catch (err) {
      setError(err instanceof ApiError ? err.code : "Upload failed.");
    } finally {
      setBusy(false);

      if (fileRef.current) fileRef.current.value = "";
    }
  };

  if (!open || typeof document === "undefined") return null;

  return createPortal(
    <div className="fixed inset-0 z-[80] flex items-center justify-center bg-ink/30 p-4" role="dialog" aria-modal="true" aria-label={title} onClick={() => !busy && onClose()}>
      <div className="w-full max-w-lg overflow-hidden rounded-2xl bg-white shadow-2xl ring-1 ring-stone-200" onClick={(event) => event.stopPropagation()}>
        <div className="flex items-start justify-between gap-3 border-b border-stone-200 px-5 py-4">
          <div>
            <p className="text-base font-semibold text-ink">{title}</p>
            {hint ? <p className="mt-0.5 text-xs text-ink-faint">{hint}</p> : null}
          </div>
          <button type="button" className="rounded-full px-2 text-lg leading-none text-ink-faint hover:bg-stone-100" onClick={onClose} disabled={busy} aria-label="Close">
            ×
          </button>
        </div>

        <div className="flex gap-1 border-b border-stone-200 px-5 pt-3">
          {(["upload", "library"] as const).map((value) => (
            <button
              key={value}
              type="button"
              className={`-mb-px rounded-t-md border-b-2 px-3 py-2 text-sm font-medium ${tab === value ? "border-brand-600 text-ink" : "border-transparent text-ink-faint hover:text-ink"}`}
              onClick={() => setTab(value)}
            >
              {value === "upload" ? "Upload new" : `Choose from library${library ? ` (${library.length})` : ""}`}
            </button>
          ))}
        </div>

        <div className="max-h-[60vh] overflow-y-auto p-5">
          {tab === "upload" ? (
            <label
              className={`flex cursor-pointer flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed px-4 py-10 text-center transition ${dragging ? "border-brand-500 bg-brand-50" : "border-[color:var(--hairline-strong)] hover:border-brand-500"}`}
              onDragOver={(event) => {
                event.preventDefault();
                setDragging(true);
              }}
              onDragLeave={() => setDragging(false)}
              onDrop={(event) => {
                event.preventDefault();
                setDragging(false);
                const file = event.dataTransfer.files?.[0];

                if (file && !busy) void upload(file);
              }}
            >
              <span className="text-sm font-semibold text-ink">{busy ? "Uploading and reading carefully…" : "Drop a PDF here or click to choose"}</span>
              <span className="text-xs text-ink-faint">It is added to your Evidence library and becomes an exhibit.</span>
              <input
                ref={fileRef}
                type="file"
                accept="application/pdf"
                className="sr-only"
                disabled={busy}
                onChange={(event) => {
                  const file = event.target.files?.[0];

                  if (file) void upload(file);
                }}
              />
            </label>
          ) : (
            <div className="space-y-3">
              <input className="input" placeholder="Search your documents" value={search} onChange={(event) => setSearch(event.target.value)} aria-label="Search your documents" />
              {library === null ? (
                <p className="text-sm text-ink-faint">Loading…</p>
              ) : listed.length === 0 ? (
                <p className="text-sm text-ink-faint">{library.length === 0 ? "Your Evidence library is empty. Upload a new PDF instead." : "No document matches."}</p>
              ) : (
                <ul className="divide-y divide-stone-100 rounded-xl ring-1 ring-stone-200">
                  {listed.map((item) => (
                    <li key={item.id}>
                      <button
                        type="button"
                        className="flex w-full items-center gap-3 px-3 py-2.5 text-left text-sm hover:bg-brand-50"
                        onClick={() => {
                          onChosen(item, null);
                          onClose();
                        }}
                      >
                        <span aria-hidden>📄</span>
                        <span className="min-w-0 flex-1 truncate text-ink">{item.title}</span>
                        {item.source === "agent_research" ? <span className="badge bg-sky-50 text-sky-800">Found by Elpis</span> : null}
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
          {error ? <p className="mt-3 text-xs text-red-600">{error}</p> : null}
        </div>
      </div>
    </div>,
    document.body,
  );
}
