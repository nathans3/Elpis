"use client";

import { useEffect, useState } from "react";
import { api } from "@/lib/api/client";

let cached: Promise<boolean> | null = null;

/** Whether uploads are read by Claude; fetched once per page load. */
export function useClaudeReading(): boolean | null {
  const [value, setValue] = useState<boolean | null>(null);

  useEffect(() => {
    cached ??= api
      .aiStatus()
      .then((status) => status.claudeReading)
      .catch(() => true);
    let live = true;
    void cached.then((result) => {
      if (live) setValue(result);
    });

    return () => {
      live = false;
    };
  }, []);

  return value;
}

/** An amber note shown while documents are read by the basic offline rules. */
export function ReadingModeNote({ className = "" }: { className?: string }) {
  const claude = useClaudeReading();

  if (claude !== false) {
    return null;
  }

  return (
    <div role="note" className={`rounded-[10px] border border-amber-200 bg-amber-50 px-3 py-2 text-xs leading-5 text-amber-900 ${className}`}>
      <strong className="font-semibold">Basic reading mode.</strong> Uploaded PDFs are read with simple text rules: scanned PDFs can&apos;t be read and fewer fields are filled in. Add an Anthropic API key (ANTHROPIC_API_KEY) to the server so Claude reads every document fully.
    </div>
  );
}
