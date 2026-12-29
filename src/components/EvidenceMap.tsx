import Link from "next/link";
import type { BuildState } from "@/lib/records/build-map";
import type { SourceSummary } from "@/lib/records/grow";

export const BUILD_BADGE: Record<BuildState, { label: string; className: string }> = {
  included: { label: "In the letter", className: "bg-emerald-50 text-emerald-800" },
  building: { label: "Being built", className: "bg-sky-50 text-sky-800" },
  needs_claude: { label: "Needs Claude", className: "bg-violet-50 text-violet-800" },
  needs_you: { label: "Needs you", className: "bg-amber-50 text-amber-800" },
  found_nothing: { label: "Nothing found", className: "bg-slate-100 text-ink-soft" },
  needs_upload: { label: "Add evidence", className: "bg-slate-100 text-ink-faint" },
  not_claimed: { label: "Not claimed", className: "bg-slate-100 text-ink-faint" },
};

const ORDER: BuildState[] = ["included", "building", "needs_claude", "needs_you", "found_nothing", "needs_upload", "not_claimed"];

function tally(parts: SourceSummary["parts"]): string {
  const words: Partial<Record<BuildState, string>> = {
    included: "in the letter",
    building: "being built",
    needs_claude: "waiting for Claude",
    needs_you: "need something from you",
    found_nothing: "nothing found",
  };

  return ORDER.filter((state) => words[state])
    .map((state) => [state, parts.filter((part) => part.state === state).length] as const)
    .filter(([, count]) => count > 0)
    .map(([state, count]) => `${count} ${words[state]}`)
    .join(" · ");
}

/**
 * What the user gave Elpis and what each thing builds: for every kind of
 * upload, the parts of the letter it feeds and how far each one got, so the
 * link between evidence and letter is always visible.
 */
export function EvidenceMap({
  petitionId,
  sources,
  t,
  claude,
}: {
  petitionId: string;
  sources: SourceSummary[];
  t: (key: string) => string;
  claude: boolean;
}) {
  const base = `/petitions/${petitionId}`;
  const given = sources.filter((source) => source.given && source.parts.length > 0);
  const missing = sources.filter((source) => !source.given && source.parts.length > 0);
  const waitingForClaude = new Set(given.flatMap((source) => source.parts.filter((part) => part.state === "needs_claude").map((part) => part.taskId))).size;

  return (
    <div className="card overflow-hidden p-0">
      <div className="border-b border-stone-200/80 px-5 py-4">
        <h3 className="font-serif text-xl text-ink">What your evidence builds</h3>
        <p className="mt-1 text-sm text-ink-soft">
          Each thing you add builds parts of the letter by itself. Here is what each upload is building, and what is still waiting.
        </p>
        {!claude && waitingForClaude > 0 ? (
          <p className="mt-3 rounded-[10px] bg-violet-50 px-3 py-2 text-[13px] text-violet-900 ring-1 ring-violet-100">
            {waitingForClaude} part{waitingForClaude === 1 ? "" : "s"} can be built from what you already uploaded once Claude is connected: the steps that find and read
            web pages (journal pages, news, rankings) need <code className="text-[12px]">ANTHROPIC_API_KEY</code> on the server. They then run by themselves.
          </p>
        ) : null}
      </div>
      <ul className="divide-y divide-stone-100">
        {given.map((source) => (
          <li key={source.key}>
            <details className="group px-5 py-3">
              <summary className="flex cursor-pointer list-none flex-wrap items-baseline justify-between gap-x-4 gap-y-1 text-sm">
                <span className="font-medium text-ink">
                  <span className="mr-1.5 text-emerald-600">✓</span>
                  {source.label}
                </span>
                <span className="text-xs text-ink-soft">
                  builds {source.parts.length} part{source.parts.length === 1 ? "" : "s"}: {tally(source.parts) || "none yet"}
                </span>
              </summary>
              <ul className="mt-2 space-y-1.5 pl-5">
                {[...source.parts]
                  .sort((a, b) => ORDER.indexOf(a.state) - ORDER.indexOf(b.state))
                  .map((part) => (
                    <li key={part.taskId} className="flex items-start gap-3 text-sm">
                      <span className={`badge mt-0.5 shrink-0 ${BUILD_BADGE[part.state].className}`}>{BUILD_BADGE[part.state].label}</span>
                      <span className="min-w-0">
                        <Link href={`${base}/agents/${part.criterionKey}?task=${part.taskId}`} className="text-ink hover:underline">
                          {t(part.titleKey)}
                        </Link>
                        {part.state !== "included" ? <span className="block text-xs text-ink-faint">{part.reason}</span> : null}
                      </span>
                    </li>
                  ))}
              </ul>
            </details>
          </li>
        ))}
        {missing.length > 0 ? (
          <li className="px-5 py-3">
            <p className="text-xs font-semibold uppercase tracking-wide text-ink-faint">Not added yet</p>
            <ul className="mt-2 space-y-1.5">
              {missing.map((source) => (
                <li key={source.key} className="flex flex-wrap items-baseline justify-between gap-x-4 text-sm">
                  <span className="text-ink-soft">
                    {source.label}{" "}
                    <span className="text-xs text-ink-faint">
                      would build {source.parts.length} part{source.parts.length === 1 ? "" : "s"}:{" "}
                      {source.parts
                        .slice(0, 4)
                        .map((part) => t(part.titleKey))
                        .join(", ")}
                      {source.parts.length > 4 ? "…" : ""}
                    </span>
                  </span>
                  <Link href={`${base}/${source.href}`} className="shrink-0 text-[13px] font-medium text-brand-700 hover:underline">
                    Add in {source.where} →
                  </Link>
                </li>
              ))}
            </ul>
          </li>
        ) : null}
      </ul>
    </div>
  );
}
