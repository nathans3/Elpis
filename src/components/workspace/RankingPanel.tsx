"use client";

import { useMemo, useState } from "react";
import { useI18n } from "@/lib/i18n/context";
import { api, ApiError } from "@/lib/api/client";
import { RANKING_EVIDENCE_TAG, readCandidates } from "@/lib/pipeline/rankings";
import { chooseBestRanking } from "@/lib/pipeline/scimago";
import { formatPercent, rankingNumbers, uniqueJournals } from "@/lib/pipeline/views";
import type { EvidenceItem, EvidenceRow } from "@/lib/types";
import { PDF_MIME } from "@/lib/validation/pdf";

const ERROR_TEXT: Record<string, string> = {
  not_scimago_export: "This file is not a Scimago ranking export. Use “Download data” on the category ranking page.",
  empty_scimago_export: "The export has no journals in it.",
  filtered_by_country:
    "This list is filtered to one country or region. Download the full category ranking instead.",
  year_missing: "The export does not say which year it covers.",
  category_required: "Type the Scimago category name this list is for.",
  journal_not_in_list:
    "The journal is not in this list. Check that it is one of the journal's own categories, or enter the journal's ISSN.",
  invalid_issn: "That ISSN is not valid (e.g. 1529-2401).",
  rank_exceeds_total: "The position cannot be larger than the total.",
  candidate_not_found: "Upload the ranking for this category first.",
};

const STATUS_STYLE: Record<string, string> = {
  ok: "bg-emerald-50 text-emerald-800",
  needs_printout: "bg-amber-50 text-amber-800",
  blocked: "bg-amber-50 text-amber-800",
  not_found: "bg-red-50 text-red-700",
  needs_input: "bg-amber-50 text-amber-800",
  pending: "bg-slate-100 text-ink-faint",
};

/**
 * Scimago ranking per unique journal. Shows the best valid category ranking,
 * and lets the user complete it without automated access: upload the
 * category export (position and total are computed from it), attach the
 * printed ranking page, or enter the numbers by hand.
 */
export function RankingPanel({
  petitionId,
  rows,
  publications,
  evidence,
  discipline,
  onChanged,
}: {
  petitionId: string;
  rows: EvidenceRow[];
  publications: EvidenceRow[];
  evidence: EvidenceItem[];
  discipline: string;
  onChanged: () => void;
}) {
  const { t } = useI18n();
  const journals = useMemo(() => uniqueJournals(publications), [publications]);
  const byKey = useMemo(
    () => new Map(rows.map((row) => [row.values.journal_key ?? "", row])),
    [rows],
  );

  return (
    <div className="card space-y-4 p-4">
      <div>
        <h4 className="font-medium text-ink">{t("tables.journal_rankings.caption")}</h4>
        <p className="text-xs text-ink-faint">{t("evidence.scimago_pdf")}</p>
      </div>
      {journals.length === 0 ? (
        <p className="text-sm text-ink-faint">{t("workspace.noPreview")}</p>
      ) : null}
      {journals.map((journal) => {
        const row = byKey.get(journal.key);

        return row ? (
          <RankingRow
            key={journal.key}
            petitionId={petitionId}
            row={row}
            evidence={evidence}
            discipline={discipline}
            onChanged={onChanged}
          />
        ) : (
          <div key={journal.key} className="rounded-lg border border-stone-200 p-3 text-sm">
            <p className="font-medium text-ink">{journal.name}</p>
            <p className="text-xs text-ink-faint">{t("pipeline.running")}</p>
          </div>
        );
      })}
    </div>
  );
}

function RankingRow({
  petitionId,
  row,
  evidence,
  discipline,
  onChanged,
}: {
  petitionId: string;
  row: EvidenceRow;
  evidence: EvidenceItem[];
  discipline: string;
  onChanged: () => void;
}) {
  const { t } = useI18n();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [category, setCategory] = useState("");
  const [issn, setIssn] = useState("");
  const [manual, setManual] = useState({ category: "", year: "", rank: "", total: "" });
  const [showManual, setShowManual] = useState(false);

  const numbers = rankingNumbers(row);
  const candidates = readCandidates(row);
  const best = chooseBestRanking(candidates, discipline);
  const status = row.values.status || "pending";
  const pdf = evidence.find((item) => row.evidenceItemIds.includes(item.id));

  const run = async (action: () => Promise<unknown>) => {
    setBusy(true);
    setError(null);

    try {
      await action();
      onChanged();
    } catch (err) {
      const code = err instanceof ApiError ? err.code : "error";
      setError(ERROR_TEXT[code] ?? code);
    } finally {
      setBusy(false);
    }
  };

  const onCsv = (file: File) =>
    run(async () => {
      const csv = await file.text();
      await api.rankingAction(petitionId, row.id, {
        action: "csv",
        csv,
        category: category.trim() || undefined,
        issn: issn.trim() || undefined,
      });
    });

  const onPdf = (file: File) =>
    run(async () => {
      if (!best) {
        throw new ApiError("candidate_not_found");
      }

      if (file.type !== PDF_MIME) {
        throw new ApiError("wrong_mime");
      }

      const item = await api.uploadEvidence(
        petitionId,
        file,
        `Scimago ranking: ${row.values.journal} — ${best.category} (${best.year})`,
        [RANKING_EVIDENCE_TAG],
      );
      await api.rankingAction(petitionId, row.id, {
        action: "attach",
        evidenceItemId: item.id,
        category: best.category,
        year: best.year,
      });
    });

  const onManual = () =>
    run(async () => {
      await api.rankingAction(petitionId, row.id, {
        action: "manual",
        category: manual.category.trim(),
        year: manual.year.trim(),
        rank: Number(manual.rank),
        total: Number(manual.total),
      });
      setManual({ category: "", year: "", rank: "", total: "" });
      setShowManual(false);
    });

  return (
    <div className="space-y-2 rounded-lg border border-stone-200 p-3 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <p className="font-medium text-ink">{row.values.journal}</p>
          <p className="text-xs text-ink-faint">
            {row.values.issn ? `ISSN ${row.values.issn}` : "ISSN unknown"}
          </p>
        </div>
        <span className={`badge ${STATUS_STYLE[status] ?? STATUS_STYLE.pending}`}>{status === "needs_printout" ? "needs printout" : status.replace("_", " ")}</span>
      </div>

      {numbers && row.values.category ? (
        <p className="text-ink">
          Position <strong>{numbers.rank}</strong> of <strong>{numbers.total}</strong> in{" "}
          <em>{row.values.category}</em> ({row.values.year}) — top{" "}
          <strong>{formatPercent(numbers.percent)}%</strong>
          {pdf ? <span className="ml-2 text-xs text-emerald-700">✓ {pdf.title}</span> : null}
        </p>
      ) : null}

      {candidates.length > 1 ? (
        <details className="text-xs text-ink-soft">
          <summary className="cursor-pointer">{candidates.length} categories checked</summary>
          <ul className="mt-1 space-y-0.5">
            {candidates.map((c) => (
              <li key={`${c.category}|${c.year}`}>
                {c.category} ({c.year}): {c.rank} of {c.total} — top{" "}
                {formatPercent((c.rank / c.total) * 100)}% · {c.method}
                {c.evidenceItemId ? " · PDF" : ""}
              </li>
            ))}
          </ul>
        </details>
      ) : null}

      {row.values.note ? <p className="text-xs text-amber-800">{row.values.note}</p> : null}

      {status !== "ok" ? (
        <div className="space-y-2 rounded-md bg-slate-50 p-2">
          {status === "blocked" && !row.values.note ? (
            <p className="text-xs text-ink-soft">{t("pipeline.ranking.blocked")}</p>
          ) : null}
          {status !== "needs_printout" ? (
            <ol className="list-decimal space-y-0.5 pl-4 text-xs text-ink-soft">
              <li>Open the journal on Scimago (button below) and click the subject category it ranks best in.</li>
              <li>On that category&apos;s ranking page click “Download data” and upload the file here: Elpis finds the journal’s position.</li>
              <li>Save the same ranking page as PDF (browser → Print → Save as PDF) and attach it as the exhibit.</li>
            </ol>
          ) : (
            <p className="text-xs text-ink-soft">The rank is in. Open the ranking page, save it as PDF (Print → Save as PDF) and attach it as the exhibit.</p>
          )}
          <div className="flex flex-wrap items-center gap-2">
            {row.values.scimago_url ? (
              <a
                href={row.values.scimago_url}
                target="_blank"
                rel="noopener noreferrer"
                className="btn-secondary px-3 py-1.5 text-xs"
              >
                {t("pipeline.ranking.openScimago")} ↗
              </a>
            ) : null}
            <label className="btn-secondary cursor-pointer px-3 py-1.5 text-xs">
              {t("pipeline.ranking.uploadCsv")}
              <input
                type="file"
                accept=".csv,text/csv,.xls,text/plain"
                className="sr-only"
                disabled={busy}
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  e.target.value = "";

                  if (file) {
                    void onCsv(file);
                  }
                }}
              />
            </label>
            {best && !best.evidenceItemId ? (
              <label className="btn-primary cursor-pointer px-3 py-1.5 text-xs">
                {t("pipeline.ranking.uploadPdf")}
                <input
                  type="file"
                  accept="application/pdf"
                  className="sr-only"
                  disabled={busy}
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    e.target.value = "";

                    if (file) {
                      void onPdf(file);
                    }
                  }}
                />
              </label>
            ) : null}
          </div>
          <div className="grid gap-2 sm:grid-cols-2">
            <input
              className="input text-xs"
              placeholder="Category (only if not detected from the file)"
              value={category}
              onChange={(e) => setCategory(e.target.value)}
            />
            {!row.values.issn ? (
              <input
                className="input text-xs"
                placeholder="Journal ISSN (e.g. 1529-2401)"
                value={issn}
                onChange={(e) => setIssn(e.target.value)}
              />
            ) : null}
          </div>
          <button
            type="button"
            className="text-xs text-brand-700 hover:underline"
            onClick={() => setShowManual((open) => !open)}
          >
            {t("pipeline.ranking.manual")}
          </button>
          {showManual ? (
            <div className="grid gap-2 sm:grid-cols-4">
              <input
                className="input text-xs sm:col-span-2"
                placeholder="Scimago category"
                value={manual.category}
                onChange={(e) => setManual({ ...manual, category: e.target.value })}
              />
              <input
                className="input text-xs"
                placeholder="Year"
                inputMode="numeric"
                value={manual.year}
                onChange={(e) => setManual({ ...manual, year: e.target.value })}
              />
              <div className="flex gap-1">
                <input
                  className="input text-xs"
                  placeholder="Position"
                  inputMode="numeric"
                  value={manual.rank}
                  onChange={(e) => setManual({ ...manual, rank: e.target.value })}
                />
                <input
                  className="input text-xs"
                  placeholder="Total"
                  inputMode="numeric"
                  value={manual.total}
                  onChange={(e) => setManual({ ...manual, total: e.target.value })}
                />
              </div>
              <button
                type="button"
                className="btn-secondary px-3 py-1.5 text-xs sm:col-span-4 sm:justify-self-start"
                onClick={() => void onManual()}
                disabled={busy}
              >
                {t("pipeline.ranking.save")}
              </button>
            </div>
          ) : null}
        </div>
      ) : null}

      {error ? <p className="text-xs text-red-600">{error}</p> : null}
    </div>
  );
}
