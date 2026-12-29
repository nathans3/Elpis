/**
 * Verbatim-quote matching. A petition quote may omit text ("…" / "...") and
 * may contain bracketed alterations ("[e]vidence", "[my]"), which are the
 * standard legal conventions. Everything else must appear in the source, in
 * order. Pure, so it runs identically on the server and in tests.
 */

/** Normalize text for comparison: typography, ligatures, hyphenation, spacing. */
export function normalizeForMatch(value: string): string {
  return (
    value
      .normalize("NFKC")
      // The footer Elpis prints on every captured page ("<url> — captured <time> — page 3/9")
      // lands mid-sentence when a passage crosses a page break.
      .replace(/\S+ — captured \d{4}-\d\d-\d\dT[\d:.]+Z — page \d+\/\d+/g, " ")
      // Words split across lines with a hyphen in extracted PDF text.
      .replace(/(\w)-\s*\n\s*(\w)/g, "$1$2")
      .replace(/[‘’‚‛′`´]/g, "'")
      .replace(/[“”„‟″]/g, '"')
      .replace(/[‐-―−]/g, "-")
      .replace(/ /g, " ")
      // Footnote markers ("[27]", "[^ 22]") and list bullets are layout, not words.
      .replace(/\[\^?\s*\d{1,3}\s*\]/g, " ")
      .replace(/[•●▪‣⁃]/g, " ")
      .replace(/\s+/g, " ")
      .replace(/ ([).,;:!?])/g, "$1")
      // "h -index" (italic markup in extracted text) == "h-index".
      .replace(/ ?- ?/g, "-")
      .replace(/([(]) /g, "$1")
      .trim()
      .toLowerCase()
  );
}

/** Split a quote into the literal pieces that must appear in the source. */
export function quotePieces(quote: string): string[] {
  return quote
    .split(/…|\.\.\.|\[\s*\.\.\.\s*\]|\[\s*…\s*\]/)
    .flatMap((fragment) => fragment.split(/\[[^\]]*\]/))
    .map((piece) => normalizeForMatch(piece).replace(/^[\s,.;:'"-]+|[\s,.;:'"-]+$/g, ""))
    .filter((piece) => piece.replace(/[^a-z0-9]/g, "").length >= 3);
}

export interface QuoteMatch {
  ok: boolean;
  /** The first piece that was not found (for the user-facing note). */
  missing?: string;
  checkedPieces: number;
}

/** Are all pieces of the quote present in the source text, in order? */
export function matchQuote(quote: string, sourceText: string): QuoteMatch {
  const pieces = quotePieces(quote);
  const haystack = normalizeForMatch(sourceText);
  let from = 0;

  if (pieces.length === 0) {
    return { ok: false, missing: quote.trim(), checkedPieces: 0 };
  }

  for (const piece of pieces) {
    const at = haystack.indexOf(piece, from);

    if (at === -1) {
      return { ok: false, missing: piece, checkedPieces: pieces.length };
    }

    from = at + piece.length;
  }

  return { ok: true, checkedPieces: pieces.length };
}

/** "funded | published" -> ["funded", "published"] (empty entries dropped). */
export function parseEmphasis(value: string | undefined): string[] {
  return (value ?? "")
    .split("|")
    .map((phrase) => phrase.trim())
    .filter(Boolean);
}

/**
 * Elpis's own plain-language lines (Claude's summaries) may put a term in
 * quotation marks ("integrated stress response"). Only verified passages are
 * printed in quotation marks, so a short quoted term (up to six words) loses
 * its marks; a longer quotation is left for the grounding check to judge.
 */
export function withoutScareQuotes(text: string): string {
  return text.replace(/["“]([^"“”]{1,80})["”]/g, (whole, inner: string) => (inner.trim().split(/\s+/).length <= 6 ? inner : whole));
}
