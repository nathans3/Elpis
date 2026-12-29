"use client";

import { useRef, useState } from "react";
import { useI18n } from "@/lib/i18n/context";
import { api, ApiError } from "@/lib/api/client";
import type { EvidenceItem } from "@/lib/types";
import { PDF_MIME } from "@/lib/validation/pdf";

/** Upload a PDF as evidence, optionally pre-linked to a criterion. */
export function EvidenceUpload({
  petitionId,
  criterionKey,
  onUploaded,
}: {
  petitionId: string;
  criterionKey?: string;
  onUploaded: (item: EvidenceItem) => void;
}) {
  const { t } = useI18n();
  const inputRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const onFile = async (file: File) => {
    setError(null);

    if (file.type !== PDF_MIME) {
      setError("wrong_mime");

      return;
    }

    setBusy(true);

    try {
      const item = await api.uploadEvidence(
        petitionId,
        file,
        file.name.replace(/\.pdf$/i, ""),
        criterionKey ? [criterionKey] : [],
      );
      onUploaded(item);
    } catch (err) {
      setError(err instanceof ApiError ? err.code : "error");
    } finally {
      setBusy(false);

      if (inputRef.current) {
        inputRef.current.value = "";
      }
    }
  };

  return (
    <div>
      <input
        ref={inputRef}
        type="file"
        accept="application/pdf"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];

          if (file) {
            void onFile(file);
          }
        }}
      />
      <button
        type="button"
        className="btn-secondary"
        onClick={() => inputRef.current?.click()}
        disabled={busy}
      >
        {busy ? t("common.loading") : t("workspace.uploadEvidence")}
      </button>
      {error ? <p className="mt-1 text-sm text-red-600">{error}</p> : null}
    </div>
  );
}
