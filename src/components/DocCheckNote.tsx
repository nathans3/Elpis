"use client";

import { docCheckMessage, type DocCheck } from "@/lib/documents/kinds";

/**
 * The line under an upload once Elpis has read the file: a green tick when it
 * is the expected kind of document, an amber warning (replace or keep) when it
 * looks like something else, grey when it could not tell.
 */
export function DocCheckNote({
  check,
  onReplace,
  onKeep,
}: {
  check: DocCheck;
  onReplace?: () => void;
  onKeep?: () => void;
}) {
  const message = docCheckMessage(check);

  if (check.match === "yes") {
    return <p className="text-[13px] text-emerald-700">✓ {message}</p>;
  }

  if (check.match === "no") {
    return (
      <div className="rounded-[8px] bg-amber-50 px-3 py-2 text-[13px] text-amber-900 ring-1 ring-amber-200">
        <p>{message} Please check you chose the right file.</p>
        {onReplace || onKeep ? (
          <div className="mt-1.5 flex gap-3">
            {onReplace ? (
              <button type="button" className="font-medium underline underline-offset-2" onClick={onReplace}>
                Replace file
              </button>
            ) : null}
            {onKeep ? (
              <button type="button" className="text-amber-800/80 underline underline-offset-2" onClick={onKeep}>
                Keep anyway
              </button>
            ) : null}
          </div>
        ) : null}
      </div>
    );
  }

  return <p className="text-[13px] text-ink-faint">{message}</p>;
}
