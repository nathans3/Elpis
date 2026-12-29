"use client";

import { useState } from "react";
import { api, ApiError } from "@/lib/api/client";
import { STANDARD_REFERENCES, standardReferenceTag } from "@/lib/references/standard";
import type { EvidenceItem } from "@/lib/types";
import { EvidenceSlot } from "./FieldInput";

/**
 * Standard references (USCIS Policy Manual passages, metric definitions, ...)
 * are attached once and cited by every section that quotes them.
 */
export function ReferenceLibrary({
  petitionId,
  evidence,
  onChanged,
}: {
  petitionId: string;
  evidence: EvidenceItem[];
  onChanged: () => void;
}) {
  const [error, setError] = useState<string | null>(null);

  const attach = async (referenceId: string, evidenceId: string) => {
    setError(null);
    const tag = standardReferenceTag(referenceId);

    try {
      // Detach the tag from any previously attached item, then tag the new one.
      for (const item of evidence.filter((entry) => entry.criterionKeys.includes(tag) && entry.id !== evidenceId)) {
        await api.linkEvidence(petitionId, item.id, item.criterionKeys.filter((key) => key !== tag));
      }

      const target = evidence.find((entry) => entry.id === evidenceId);

      if (target && !target.criterionKeys.includes(tag)) {
        await api.linkEvidence(petitionId, target.id, [...target.criterionKeys, tag]);
      }

      onChanged();
    } catch (err) {
      setError(err instanceof ApiError ? err.code : "error");
    }
  };

  return (
    <div className="space-y-3">
      {STANDARD_REFERENCES.map((reference) => {
        const tag = standardReferenceTag(reference.id);
        const attached = evidence.find((item) => item.deletedAt === null && item.criterionKeys.includes(tag));

        return (
          <div key={reference.id} className="card space-y-2 p-4 text-sm">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <p className="font-medium text-ink">{reference.title}</p>
                <p className="text-xs text-ink-faint">Used in: {reference.usedBy.join(" · ")}</p>
              </div>
              <span className={`badge ${attached ? "bg-emerald-50 text-emerald-800" : "bg-amber-50 text-amber-800"}`}>
                {attached ? "Attached" : "Not attached"}
              </span>
            </div>
            <p className="text-xs text-ink-soft">
              {reference.printHint}{" "}
              <a className="text-brand-700 underline" href={reference.url} target="_blank" rel="noopener noreferrer">
                Open source ↗
              </a>
            </p>
            <EvidenceSlot
              id={`ref-${reference.id}`}
              petitionId={petitionId}
              evidence={evidence}
              value={attached?.id ?? ""}
              onChange={(id) => (id ? void attach(reference.id, id) : undefined)}
              tags={[tag]}
              onUploaded={() => onChanged()}
            />
          </div>
        );
      })}
      {error ? <p className="text-sm text-red-600">{error}</p> : null}
    </div>
  );
}
