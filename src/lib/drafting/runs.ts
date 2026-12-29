import type { TextRun } from "@/lib/types";

/** Small helpers for composing inline text runs with exhibit placeholders. */

export function t(text: string, opts?: { bold?: boolean; italic?: boolean }): TextRun {
  return { text, bold: opts?.bold, italic: opts?.italic };
}

/** An exhibit citation placeholder resolved at render time. */
export function exhibit(evidenceItemIds: string[]): TextRun {
  return { text: "", exhibitRef: evidenceItemIds };
}

/**
 * Render a verbatim quote in curly quotes. Each emphasized phrase (first
 * occurrence, non-overlapping) is bold and followed by an italic
 * "[emphasis added]" marker, the reference petition's convention.
 */
export function quoteRuns(
  quote: string,
  emphasis: string | string[] | null | undefined,
): TextRun[] {
  const phrases = (Array.isArray(emphasis) ? emphasis : emphasis ? [emphasis] : [])
    .map((phrase) => phrase.trim())
    .filter(Boolean);
  const spans: { start: number; end: number }[] = [];

  for (const phrase of phrases) {
    const start = quote.indexOf(phrase);

    if (start === -1) {
      continue;
    }

    const end = start + phrase.length;

    if (spans.some((span) => start < span.end && end > span.start)) {
      continue;
    }

    spans.push({ start, end });
  }

  spans.sort((a, b) => a.start - b.start);

  const runs: TextRun[] = [t("\u201c")];
  let cursor = 0;

  for (const span of spans) {
    if (span.start > cursor) {
      runs.push(t(quote.slice(cursor, span.start)));
    }

    runs.push(t(quote.slice(span.start, span.end), { bold: true }));
    runs.push(t(" "));
    runs.push(t("[emphasis added]"));
    cursor = span.end;
  }

  runs.push(t(`${quote.slice(cursor)}\u201d`));

  return runs.filter((run) => run.text.length > 0);
}
