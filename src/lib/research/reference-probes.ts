import type { StandardReference } from "@/lib/references/standard";

/** References printed from the same page share one exhibit (pure, tested). */
export function referenceGroups(references: StandardReference[]): { url: string; references: StandardReference[] }[] {
  const groups = new Map<string, StandardReference[]>();

  for (const reference of references) {
    groups.set(reference.url, [...(groups.get(reference.url) ?? []), reference]);
  }

  return [...groups].map(([url, list]) => ({ url, references: list }));
}

/**
 * Passages that must be on the printed page: from each quote, its longest
 * stretch without an omission ("…") or an altered letter ("[P]"), so the
 * check is word for word. At most three, longest first.
 */
export function referenceProbes(references: StandardReference[]): string[] {
  const pieces = references.flatMap((reference) =>
    reference.quotes.map(
      (quote) =>
        quote.text
          .split(/…|\n|\[[A-Za-z]\]/)
          .map((piece) => piece.trim().replace(/^[,;:.\s]+|[,;:\s]+$/g, ""))
          .filter((piece) => piece.split(/\s+/).length >= 6)
          .sort((a, b) => b.length - a.length)[0],
    ),
  );

  return [...new Set(pieces.filter((piece): piece is string => Boolean(piece)))].sort((a, b) => b.length - a.length).slice(0, 3);
}
