"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useI18n } from "@/lib/i18n/context";
import { api, ApiError } from "@/lib/api/client";

export function ProfileForm({
  initialFullName,
  initialField,
}: {
  initialFullName: string;
  initialField: string;
}) {
  const { t } = useI18n();
  const router = useRouter();
  const [fullName, setFullName] = useState(initialFullName);
  const [field, setField] = useState(initialField);
  const [status, setStatus] = useState<"idle" | "saving" | "saved" | "error">(
    "idle",
  );

  const onSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    setStatus("saving");

    try {
      await api.saveProfile({ fullName, field });
      setStatus("saved");
      router.refresh();
    } catch (err) {
      setStatus(err instanceof ApiError ? "error" : "error");
    }
  };

  return (
    <form onSubmit={onSubmit} className="card p-6">
      <h2 className="text-lg font-semibold text-ink">
        {t("auth.fullName")} · {t("fields.field")}
      </h2>
      <div className="mt-4 grid gap-4 sm:grid-cols-2">
        <div>
          <label className="label" htmlFor="pf-name">
            {t("auth.fullName")}
          </label>
          <input
            id="pf-name"
            className="input"
            value={fullName}
            onChange={(e) => setFullName(e.target.value)}
          />
        </div>
        <div>
          <label className="label" htmlFor="pf-field">
            {t("fields.field")}
          </label>
          <input
            id="pf-field"
            className="input"
            value={field}
            onChange={(e) => setField(e.target.value)}
          />
        </div>
      </div>
      <div className="mt-4 flex items-center gap-3">
        <button type="submit" className="btn-primary" disabled={status === "saving"}>
          {status === "saving" ? t("common.loading") : t("common.save")}
        </button>
        {status === "saved" ? (
          <span className="text-sm text-emerald-600">{t("common.complete")}</span>
        ) : null}
        {status === "error" ? (
          <span className="text-sm text-red-600">Error</span>
        ) : null}
      </div>
    </form>
  );
}
