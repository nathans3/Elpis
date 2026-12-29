"use client";

import { useState } from "react";
import { useI18n } from "@/lib/i18n/context";
import { api, ApiError } from "@/lib/api/client";
import type { EvidenceItem } from "@/lib/types";
import type { InputFieldSchema } from "@/lib/criteria/schema";
import { FieldInput } from "./FieldInput";

/**
 * Free-form inputs for a criterion (or the shared record). Saves the whole
 * value set, so fields not shown here are preserved from `initial`.
 */
export function InputsEditor({
  petitionId,
  criterionKey,
  fields,
  initial,
  evidence,
  onUploaded,
  onSaved,
  title,
}: {
  petitionId: string;
  criterionKey: string;
  fields: InputFieldSchema[];
  initial: Record<string, string>;
  evidence: EvidenceItem[];
  onUploaded: (item: EvidenceItem) => void;
  onSaved: () => void;
  title?: string;
}) {
  const { t } = useI18n();
  const [values, setValues] = useState<Record<string, string>>(initial);
  const [status, setStatus] = useState<"idle" | "saving" | "saved" | "error">("idle");
  const [errors, setErrors] = useState<Record<string, string>>({});

  if (fields.length === 0) {
    return null;
  }

  const save = async () => {
    setStatus("saving");
    setErrors({});

    try {
      await api.saveInputs(petitionId, criterionKey, values);
      setStatus("saved");
      onSaved();
    } catch (err) {
      setStatus("error");

      if (err instanceof ApiError && err.message.includes(":")) {
        const byField: Record<string, string> = {};

        for (const entry of err.message.split(",")) {
          const [code, fieldId] = entry.split(":");

          if (fieldId) {
            byField[fieldId] = code ?? "invalid";
          }
        }

        setErrors(byField);
      }
    }
  };

  return (
    <div className="card space-y-4 p-4">
      {title ? <h3 className="font-medium text-ink">{title}</h3> : null}
      <div className="grid gap-4 sm:grid-cols-2">
        {fields.map((field) => (
          <div key={field.id} className={field.type === "textarea" || field.type === "evidence" ? "sm:col-span-2" : undefined}>
            <label className="label" htmlFor={`in-${field.id}`}>
              {t(field.labelKey)}
              {field.required ? <span className="ml-0.5 text-red-500">*</span> : null}
            </label>
            <FieldInput
              id={`in-${field.id}`}
              field={field}
              value={values[field.id] ?? ""}
              onChange={(next) => setValues((current) => ({ ...current, [field.id]: next }))}
              petitionId={petitionId}
              evidence={evidence}
              evidenceTags={field.evidenceTag ? [criterionKey, field.evidenceTag] : [criterionKey]}
              onEvidenceUploaded={onUploaded}
            />
            {field.hintKey ? <p className="mt-1 text-xs text-ink-faint">{t(field.hintKey)}</p> : null}
            {field.evidenceDescriptionKey ? (
              <p className="mt-1 text-xs text-ink-faint">{t(field.evidenceDescriptionKey)}</p>
            ) : null}
            {errors[field.id] ? (
              <p className="mt-1 text-xs text-red-600">{t(`errors.${errors[field.id]}`)}</p>
            ) : null}
          </div>
        ))}
      </div>

      <div className="flex items-center gap-3">
        <button type="button" className="btn-primary" onClick={save} disabled={status === "saving"}>
          {status === "saving" ? t("common.loading") : t("common.save")}
        </button>
        {status === "saved" ? <span className="text-sm text-emerald-600">{t("common.saved")}</span> : null}
        {status === "error" && Object.keys(errors).length === 0 ? (
          <span className="text-sm text-red-600">{t("errors.save_failed")}</span>
        ) : null}
      </div>
    </div>
  );
}
