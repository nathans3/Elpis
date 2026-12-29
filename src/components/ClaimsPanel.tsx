"use client";

import Link from "next/link";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { useI18n } from "@/lib/i18n/context";
import { api } from "@/lib/api/client";
import {
  CLAIMS_KEY,
  serializeClaims,
  type ClaimState,
} from "@/lib/records/claims";
import type { SectionCard } from "@/lib/records/status";

const STATUS_STYLE: Record<SectionCard["status"], string> = {
  ready: "bg-emerald-50 text-emerald-800",
  needs_input: "bg-amber-50 text-amber-800",
  not_started: "bg-slate-100 text-ink-faint",
  not_claimed: "bg-slate-100 text-ink-faint",
};

/** Section cards with claim switches (which criteria the petition argues). */
export function ClaimsPanel({
  petitionId,
  cards,
  claims,
}: {
  petitionId: string;
  cards: SectionCard[];
  claims: ClaimState;
}) {
  const { t } = useI18n();
  const router = useRouter();
  const [state, setState] = useState<ClaimState>(claims);
  const [saving, setSaving] = useState(false);

  const toggle = async (claimKey: string) => {
    const next = { ...state, [claimKey]: !state[claimKey] };
    setState(next);
    setSaving(true);

    try {
      await api.saveInputs(petitionId, CLAIMS_KEY, serializeClaims(next));
      router.refresh();
    } finally {
      setSaving(false);
    }
  };

  const seenClaims = new Set<string>();
  // Regulatory criteria included (grouped criteria count once).
  const included = [...new Set(cards.filter((card) => card.claimable && card.regulatory && state[card.claimKey]).map((card) => card.claimKey))].length;

  return (
    <div className="space-y-3">
      <p className={`text-sm ${included >= 3 ? "text-emerald-700" : "text-amber-800"}`}>
        {included >= 3
          ? `✓ ${included} criteria included (at least 3 are needed).`
          : `${included} of the 3 criteria you need are included. Include at least ${3 - included} more you have evidence for.`}
      </p>
      <details className="card p-4 text-sm">
        <summary className="cursor-pointer font-medium text-ink">
          {t("dashboard.claimWhat")}
        </summary>
        <p className="mt-2 text-ink-soft">{t("dashboard.claimExplainer")}</p>
        <p className="mt-2 text-ink-soft">{t("dashboard.claimHelp")}</p>
      </details>
      <div className="grid gap-3 sm:grid-cols-2">
        {cards.map((card) => {
          const firstOfClaim = !seenClaims.has(card.claimKey);
          seenClaims.add(card.claimKey);
          const claimed = state[card.claimKey] ?? false;
          const status =
            card.claimable && !claimed ? "not_claimed" : card.status;

          return (
            <div
              key={card.key}
              className={`card flex flex-col gap-3 p-4 ${status === "not_claimed" ? "opacity-70" : ""}`}
            >
              <div className="flex items-start justify-between gap-2">
                <Link
                  href={`/petitions/${petitionId}/agents/${card.key}`}
                  className="font-medium text-ink hover:underline"
                >
                  {t(card.titleKey)}
                </Link>
                <span className={`badge shrink-0 ${STATUS_STYLE[status]}`}>
                  {t(`dashboard.status.${status}`)}
                </span>
              </div>
              {card.openItems > 0 && status === "needs_input" ? (
                <p className="text-xs text-amber-800">
                  {card.openItems}{" "}
                  {card.openItems === 1
                    ? t("dashboard.openItem")
                    : t("dashboard.openItems")}
                </p>
              ) : null}
              {card.claimable && firstOfClaim ? (
                <label
                  className="flex items-center gap-2 text-xs font-medium text-ink-soft"
                  title={t("dashboard.claimHelp")}
                >
                  <input
                    type="checkbox"
                    className="h-4 w-4"
                    checked={claimed}
                    disabled={saving}
                    onChange={() => void toggle(card.claimKey)}
                  />
                  {t("dashboard.claim")}
                </label>
              ) : card.claimable ? (
                <p className="text-xs text-ink-faint">
                  {t("dashboard.claimedTogether")}
                </p>
              ) : (
                <p className="text-xs text-ink-faint">
                  {t("dashboard.alwaysIncluded")}
                </p>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
