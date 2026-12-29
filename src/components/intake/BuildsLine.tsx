"use client";

import { AGENT_TASKS } from "@/lib/agents/catalog";
import { partsBuiltFrom, type SourceKey } from "@/lib/records/build-map";
import { useI18n } from "@/lib/i18n/context";

/** "What this builds: …": the parts of the letter an upload feeds (from the evidence map). */
export function BuildsLine({ source, className = "" }: { source: SourceKey; className?: string }) {
  const { t } = useI18n();
  const parts = partsBuiltFrom(source)
    .map((taskId) => AGENT_TASKS.find((task) => task.id === taskId))
    .filter((task): task is (typeof AGENT_TASKS)[number] => Boolean(task))
    .map((task) => t(task.titleKey));

  if (parts.length === 0) return null;

  return (
    <p className={`rounded-[10px] bg-emerald-50/70 px-3 py-2 text-[13px] text-emerald-900 ring-1 ring-emerald-100 ${className}`}>
      <span className="font-semibold">What this builds ({parts.length} part{parts.length === 1 ? "" : "s"} of your letter): </span>
      {parts.join(" · ")}
    </p>
  );
}
