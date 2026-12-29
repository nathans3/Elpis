import Link from "next/link";
import { InfoTip } from "@/components/InfoTip";
import { BUILD_BADGE } from "@/components/EvidenceMap";
import type { GrowSection } from "@/lib/records/grow";

/**
 * Every part the letter can contain, what is in it now, and what each
 * missing part needs, so the user can grow the letter toward a full petition.
 */
export function GrowLetterChecklist({
  petitionId,
  sections,
  t,
}: {
  petitionId: string;
  sections: GrowSection[];
  t: (key: string) => string;
}) {
  const items = sections.flatMap((section) => section.items);
  const included = items.filter((item) => item.state === "included");
  const open = items.filter((item) => item.state === "started" || item.state === "not_started");
  const building = items.filter((item) => item.build.state === "building").length;
  // Cover letter, contents, conclusion, acknowledgements and exhibit list.
  const pages = Math.max(1, Math.round(included.reduce((sum, item) => sum + item.pages, 0) + 4));

  return (
    <div className="card overflow-hidden p-0">
      <div className="border-b border-stone-200/80 px-5 py-4">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h3 className="flex items-center gap-2 font-serif text-xl text-ink">
            Grow your letter
            <InfoTip text="Each line is one part of the petition. Parts with nothing entered are left out of the letter. A strong petition, like the reference letter (about 44 pages), fills most of them." />
          </h3>
          <p className="text-sm text-ink-soft">
            About <strong className="text-ink">{pages} pages</strong> now · {included.length} of {items.length} parts in the letter
          </p>
        </div>
        <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-stone-200/70">
          <div className="h-full rounded-full bg-emerald-500" style={{ width: `${(included.length / Math.max(1, items.length)) * 100}%` }} />
        </div>
        {open.length > 0 ? (
          <p className="mt-2 text-xs text-ink-faint">
            {open.length} part{open.length === 1 ? "" : "s"} could still be added{building > 0 ? ` (${building} being built from your uploads now)` : ""}. Each line says what it is built from and what it is waiting for.
          </p>
        ) : null}
      </div>
      <div className="divide-y divide-stone-100">
        {sections
          .filter((section) => section.items.length > 0)
          .map((section) => (
            <details key={section.criterionKey} className="group px-5 py-3" open={section.claimed && section.items.some((item) => item.state !== "included")}>
              <summary className="flex cursor-pointer list-none items-center justify-between gap-3 text-sm">
                <span className="font-medium text-ink">{t(section.titleKey)}</span>
                <span className="text-xs text-ink-faint">
                  {section.claimed
                    ? `${section.items.filter((item) => item.state === "included").length}/${section.items.length} in the letter`
                    : "not claimed"}
                </span>
              </summary>
              <ul className="mt-2 space-y-1.5">
                {section.items.map((item) => (
                  <li key={item.taskId} className="flex items-start gap-3 text-sm">
                    <span className={`badge mt-0.5 shrink-0 ${BUILD_BADGE[item.build.state].className}`}>{BUILD_BADGE[item.build.state].label}</span>
                    <div className="min-w-0 flex-1">
                      <span className="flex items-center gap-1.5">
                        <Link href={`/petitions/${petitionId}/agents/${item.criterionKey}?task=${item.taskId}`} className="text-ink hover:underline">
                          {t(item.titleKey)}
                        </Link>
                        <InfoTip text={t(`help.part.${item.taskId}`)} />
                      </span>
                      {item.state !== "not_claimed" && (item.state !== "included" || item.needs.length > 0) ? (
                        <p className={`text-xs ${item.build.state === "needs_you" || (item.state === "included" && item.needs.length > 0) ? "text-amber-800" : "text-ink-faint"}`}>{item.build.reason}</p>
                      ) : null}
                    </div>
                    {item.state === "included" ? (
                      <span className="shrink-0 text-xs text-ink-faint">~{Math.max(0.1, Math.round(item.pages * 10) / 10)} p.</span>
                    ) : null}
                  </li>
                ))}
              </ul>
            </details>
          ))}
      </div>
    </div>
  );
}
