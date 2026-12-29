"use client";

import { useState } from "react";
import { useI18n } from "@/lib/i18n/context";
import { api, ApiError } from "@/lib/api/client";
import type { EvidenceItem } from "@/lib/types";

interface PlanItem {
  journal: string;
  frequency: number;
  candidateUrl: string | null;
  alreadyResearched: boolean;
}

export function ResearchPanel({
  petitionId,
  criterionKey,
  labelKey,
  kind,
  onSourceAdded,
}: {
  petitionId: string;
  criterionKey: string;
  labelKey: string;
  kind?: string;
  onSourceAdded: (item: EvidenceItem) => void;
}) {
  const { t } = useI18n();
  const [plan, setPlan] = useState<PlanItem[] | null>(null);
  const [deferred, setDeferred] = useState<{ journal: string }[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [active, setActive] = useState<string | null>(null);

  const runPlan = async () => {
    setBusy(true);
    setError(null);

    try {
      const result = await api.researchPlan(petitionId, criterionKey, kind);
      setPlan(result.selected);
      setDeferred(result.deferred);
    } catch (err) {
      setError(err instanceof ApiError ? err.code : "error");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="card p-4">
      <div className="flex items-center justify-between">
        <div>
          <h3 className="font-medium text-ink">{t("workspace.research")}</h3>
          <p className="text-xs text-ink-faint">{t(labelKey)}</p>
        </div>
        <button type="button" className="btn-secondary" onClick={runPlan} disabled={busy}>
          {busy ? t("common.loading") : t("workspace.runResearch")}
        </button>
      </div>

      {error ? <p className="mt-2 text-sm text-red-600">{error}</p> : null}

      {plan ? (
        <div className="mt-4 space-y-2">
          <p className="text-xs text-ink-faint">{t("workspace.reviewSources")}</p>
          {plan.length === 0 ? (
            <p className="text-sm text-ink-faint">—</p>
          ) : (
            plan.map((item) => (
              <div key={item.journal} className="rounded-lg border border-slate-200 p-3">
                <div className="flex items-center justify-between">
                  <span className="text-sm font-medium text-ink">
                    {item.journal}
                    {item.alreadyResearched ? (
                      <span className="ml-2 text-xs text-emerald-600">✓</span>
                    ) : null}
                  </span>
                  <button
                    type="button"
                    className="text-xs font-medium text-brand-600 hover:underline"
                    onClick={() =>
                      setActive(active === item.journal ? null : item.journal)
                    }
                  >
                    {t("workspace.approveSource")}
                  </button>
                </div>
                {active === item.journal ? (
                  <SourceForm
                    petitionId={petitionId}
                    criterionKey={criterionKey}
                    journalName={item.journal}
                    onDone={(created) => {
                      setActive(null);
                      onSourceAdded(created);
                    }}
                  />
                ) : null}
              </div>
            ))
          )}

          {deferred.length > 0 ? (
            <p className="pt-2 text-xs text-ink-faint">
              Deferred (lower priority): {deferred.map((d) => d.journal).join(", ")}
            </p>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

function SourceForm({
  petitionId,
  criterionKey,
  journalName,
  onDone,
}: {
  petitionId: string;
  criterionKey: string;
  journalName: string;
  onDone: (item: EvidenceItem) => void;
}) {
  const { t } = useI18n();
  const [url, setUrl] = useState("");
  const [pageTitle, setPageTitle] = useState(journalName);
  const [quote, setQuote] = useState("");
  const [emphasis, setEmphasis] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    setBusy(true);
    setError(null);

    try {
      const created = await api.approveSource(petitionId, {
        criterionKey,
        journalName,
        url,
        pageTitle,
        quote,
        emphasisPhrase: emphasis.trim().length > 0 ? emphasis.trim() : null,
      });
      onDone(created);
    } catch (err) {
      setError(err instanceof ApiError ? err.code : "error");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mt-3 space-y-2">
      <input
        className="input"
        placeholder="Official journal URL"
        value={url}
        onChange={(e) => setUrl(e.target.value)}
      />
      <input
        className="input"
        placeholder="Page title / publisher"
        value={pageTitle}
        onChange={(e) => setPageTitle(e.target.value)}
      />
      <textarea
        className="input min-h-[80px]"
        placeholder="Verbatim quote from the editorial policy"
        value={quote}
        onChange={(e) => setQuote(e.target.value)}
      />
      <input
        className="input"
        placeholder="Phrase to emphasize (must appear verbatim in the quote)"
        value={emphasis}
        onChange={(e) => setEmphasis(e.target.value)}
      />
      {error ? <p className="text-sm text-red-600">{error}</p> : null}
      <button type="button" className="btn-primary" onClick={submit} disabled={busy}>
        {busy ? t("common.loading") : t("workspace.approveSource")}
      </button>
    </div>
  );
}
