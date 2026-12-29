"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useI18n } from "@/lib/i18n/context";
import { api, ApiError } from "@/lib/api/client";

const DEFAULT_TITLE = "EB-1A Petition";

export function NewPetitionForm() {
  const { t, locale } = useI18n();
  const router = useRouter();
  const [title, setTitle] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const onSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    setError(null);
    setLoading(true);

    try {
      const petition = await api.createPetition(title.trim() || DEFAULT_TITLE, locale);
      router.push(`/petitions/${petition.id}/intake`);
      router.refresh();
    } catch (err) {
      setError(err instanceof ApiError ? err.code : "Could not create petition. Try again.");
      setLoading(false);
    }
  };

  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-3">
      <label className="label" htmlFor="petitionTitle">
        {t("dashboard.petitionTitle")}
      </label>
      <div className="flex flex-col gap-3 sm:flex-row">
        <input
          id="petitionTitle"
          className="input flex-1"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="Name your petition (optional)"
        />
        <button type="submit" className="btn-primary shrink-0 px-5" disabled={loading}>
          {loading ? (
            <span className="h-4 w-4 animate-spin rounded-full border-2 border-white/40 border-t-white" />
          ) : (
            <svg className="h-4 w-4" viewBox="0 0 20 20" fill="currentColor" aria-hidden>
              <path d="M10 4a1 1 0 011 1v4h4a1 1 0 110 2h-4v4a1 1 0 11-2 0v-4H5a1 1 0 110-2h4V5a1 1 0 011-1z" />
            </svg>
          )}
          {loading ? t("common.loading") : t("dashboard.newPetition")}
        </button>
      </div>
      {error ? <p className="text-sm text-red-600">{error}</p> : null}
    </form>
  );
}
