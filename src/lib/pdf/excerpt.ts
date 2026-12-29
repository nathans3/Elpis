import "server-only";
import { BlendMode, PDFDocument, rgb } from "pdf-lib";

/**
 * Citing-paper exhibits as excerpts: instead of the publisher's whole PDF
 * (often 10-15 MB of figures), the exhibit keeps only
 *   - the first page (title, journal, authors and their institutions),
 *   - the page(s) where the article cites and discusses the petitioner's
 *     paper, with that passage highlighted,
 *   - the reference-list page that lists the petitioner's paper, with the
 *     entry highlighted,
 * in their original order. The pages themselves are copied unchanged; the
 * highlight is a translucent mark over the lines. The full PDF stays in the
 * evidence library.
 */

export interface PdfLine {
  text: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface PdfPageText {
  text: string;
  lines: PdfLine[];
}

/** Each page's text, and its lines with their position (PDF user space). */
export async function readPdfPages(bytes: Uint8Array): Promise<PdfPageText[]> {
  const { getDocument } = await import(/* webpackIgnore: true */ "pdfjs-dist/legacy/build/pdf.mjs");
  const doc = await getDocument({ data: bytes.slice(), isEvalSupported: false, disableFontFace: true, useSystemFonts: false, verbosity: 0 }).promise;
  const pages: PdfPageText[] = [];

  try {
    for (let number = 1; number <= doc.numPages; number += 1) {
      const content = await (await doc.getPage(number)).getTextContent();
      const lines: PdfLine[] = [];
      let line: (PdfLine & { size: number; end: number }) | null = null;
      const close = () => {
        if (line && line.text.trim()) lines.push({ text: line.text, x: line.x, y: line.y, width: line.end - line.x, height: line.height });
        line = null;
      };

      for (const item of content.items) {
        if (!("str" in item) || !item.str) continue;

        const transform = item.transform as number[];
        const x = transform[4] ?? 0;
        const y = transform[5] ?? 0;
        const size = Math.hypot(transform[2] ?? 0, transform[3] ?? 0) || item.height || 10;
        const current: (PdfLine & { size: number; end: number }) | null = line;

        // A new line when the baseline moves, or a new column when the gap is wide.
        if (current && (Math.abs(y - current.y) > current.size * 0.5 || x - current.end > current.size * 3 || x < current.x - current.size)) close();

        if (!line) {
          line = { text: item.str, x, y, width: 0, height: size, size, end: x + (item.width ?? 0) };
        } else {
          const open: PdfLine & { size: number; end: number } = line;
          const gap = x - open.end > open.size * 0.12 && !/\s$/.test(open.text) && !/^\s/.test(item.str);
          open.text += (gap ? " " : "") + item.str;
          open.end = Math.max(open.end, x + (item.width ?? 0));
          open.height = Math.max(open.height, size);
        }

        if (item.hasEOL) close();
      }

      close();
      pages.push({ text: lines.map((entry) => entry.text).join("\n"), lines });
    }
  } finally {
    await doc.destroy();
  }

  return pages;
}

/** Lowercase words without punctuation; line-break hyphens rejoined. */
export function words(text: string): string[] {
  return text
    .replace(/(\w)-\s*\n\s*(\w)/g, "$1$2")
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .split(" ")
    .filter(Boolean);
}

function windows(list: string[], size: number): Set<string> {
  const out = new Set<string>();

  for (let index = 0; index + size <= list.length; index += 1) out.add(list.slice(index, index + size).join(" "));

  return out;
}

/** Whether `text` shares a run of `run` consecutive words with `target`. */
export function sharesRun(text: string[], target: Set<string>, run: number): boolean {
  for (let index = 0; index + run <= text.length; index += 1) {
    if (target.has(text.slice(index, index + run).join(" "))) return true;
  }

  return false;
}

function longestRun(text: string[], target: string[]): number {
  let best = 0;

  for (let i = 0; i < text.length; i += 1) {
    for (let j = 0; j < target.length; j += 1) {
      let run = 0;

      while (text[i + run] !== undefined && text[i + run] === target[j + run]) run += 1;
      best = Math.max(best, run);
    }
  }

  return best;
}

/** Whether a line cites reference `n` in brackets: "(14, 17, 23)", "[12–15]", "( 19 – 22 )". */
export function citesNumber(text: string, n: number): boolean {
  for (const match of text.matchAll(/[[(]\s*(\d{1,3}(?:\s*[,;–—-]\s*\d{1,3})*)\s*[\])]/g)) {
    const parts = match[1]!.split(/\s*[,;]\s*/);

    for (const part of parts) {
      const [from, to] = part.split(/\s*[–—-]\s*/).map(Number);

      if (from === n || (to !== undefined && from! <= n && n <= to)) return true;
    }
  }

  return false;
}

export interface ExcerptPlan {
  /** 0-based page numbers to keep, ascending. */
  pages: number[];
  /** Lines to highlight, per kept page. */
  highlights: Map<number, PdfLine[]>;
  citedOn: number[];
  referenceOn: number | null;
}

/**
 * Which pages to keep (pure, tested). Null when neither the citing passage
 * nor the reference entry can be located: then the full PDF is filed.
 */
export function planExcerpt(pages: PdfPageText[], target: { quote: string; title: string; doi?: string }): ExcerptPlan | null {
  if (pages.length <= 3) return null;

  const quoteWords = words(target.quote);
  const quoteRuns = windows(quoteWords, 4);
  const titleWords = words(target.title);
  const titleRuns = windows(titleWords, Math.min(5, titleWords.length));
  const doi = target.doi?.toLowerCase().trim();
  const highlights = new Map<number, PdfLine[]>();
  const mark = (page: number, line: PdfLine) => highlights.set(page, [...(highlights.get(page) ?? []), line]);

  // The citing passage: pages sharing a long run of the quoted sentence.
  const citedOn: number[] = [];

  if (quoteWords.length >= 6) {
    const longRuns = windows(quoteWords, Math.min(8, quoteWords.length));

    pages.forEach((page, index) => {
      if (!sharesRun(words(page.text), longRuns, Math.min(8, quoteWords.length))) return;

      citedOn.push(index);
      for (const line of page.lines) {
        const lineWords = words(line.text);

        if (sharesRun(lineWords, quoteRuns, 4) || (lineWords.length >= 2 && lineWords.length < 4 && quoteWords.join(" ").includes(lineWords.join(" ")) && lineWords.join(" ").length >= 12)) mark(index, line);
      }
    });
  }

  // The reference entry: the last page naming the title (or the DOI). Only
  // that entry is highlighted: the best-matching line and the lines of the
  // same entry next to it.
  let referenceOn: number | null = null;
  let entryNumber: number | null = null;

  for (let index = pages.length - 1; index > 0 && referenceOn === null; index -= 1) {
    const page = pages[index]!;
    const pageWords = words(page.text);

    if (!((titleWords.length >= 4 && sharesRun(pageWords, titleRuns, Math.min(5, titleWords.length))) || (doi && page.text.toLowerCase().includes(doi)))) continue;

    referenceOn = index;
    const scores = page.lines.map((line) => (doi && line.text.toLowerCase().includes(doi) ? 99 : longestRun(words(line.text), titleWords)));
    const best = scores.indexOf(Math.max(...scores));
    const near = (a: PdfLine, b: PdfLine) => Math.abs(a.y - b.y) < Math.max(a.height, b.height) * 2.2 && Math.abs(a.x - b.x) < Math.max(a.height, b.height) * 4;
    let first = best;
    let last = best;

    const starts = (line: PdfLine) => /^\s*\[?\d{1,3}[\].)]?\s/.test(line.text);

    // Stay inside the entry: never cross the line where the next one starts.
    while (first > 0 && !starts(page.lines[first]!) && scores[first - 1]! >= 2 && near(page.lines[first - 1]!, page.lines[first]!)) first -= 1;
    while (last < page.lines.length - 1 && !starts(page.lines[last + 1]!) && scores[last + 1]! >= 2 && near(page.lines[last + 1]!, page.lines[last]!)) last += 1;
    // The entry's opening line (authors, number) just above the title.
    if (first > 0 && !starts(page.lines[first]!) && near(page.lines[first - 1]!, page.lines[first]!)) first -= 1;

    for (let line = first; line <= last; line += 1) mark(index, page.lines[line]!);

    const number = page.lines[first]!.text.match(/^\s*\[?(\d{1,3})[\].)]?\s/);
    entryNumber = number ? Number(number[1]) : null;
  }

  // No quoted passage: the pages that cite the entry by its number, e.g. "(14, 17, 23)" or "[12-15]".
  if (citedOn.length === 0 && referenceOn !== null && entryNumber !== null) {
    for (let index = 0; index < referenceOn && citedOn.length < 2; index += 1) {
      const hits = pages[index]!.lines.filter((line) => citesNumber(line.text, entryNumber!));

      if (hits.length === 0) continue;
      if (index > 0) citedOn.push(index);
      hits.forEach((line) => mark(index, line));
    }
  }

  if (citedOn.length === 0 && referenceOn === null) return null;

  const keep = [...new Set([0, ...citedOn, ...(referenceOn === null ? [] : [referenceOn])])].sort((a, b) => a - b);

  // Not worth it when nearly every page would be kept anyway.
  if (keep.length >= pages.length - 1) return null;

  return { pages: keep, highlights, citedOn, referenceOn };
}

export interface CitingExcerpt {
  bytes: Uint8Array;
  /** 1-based page numbers of the original kept, for the exhibit title. */
  pages: number[];
  of: number;
  highlighted: number;
}

/** Build the excerpt PDF, or null to file the full paper. */
export async function excerptCitingPdf(bytes: Uint8Array, target: { quote: string; title: string; doi?: string }): Promise<CitingExcerpt | null> {
  let pages: PdfPageText[];

  try {
    pages = await readPdfPages(bytes);
  } catch {
    return null;
  }

  const plan = planExcerpt(pages, target);

  if (!plan) return null;

  const source = await PDFDocument.load(bytes, { ignoreEncryption: true });
  const out = await PDFDocument.create();
  const copied = await out.copyPages(source, plan.pages);
  let highlighted = 0;

  copied.forEach((page, position) => {
    out.addPage(page);

    for (const line of plan.highlights.get(plan.pages[position]!) ?? []) {
      page.drawRectangle({ x: line.x - 1, y: line.y - line.height * 0.25, width: line.width + 2, height: line.height * 1.2, color: rgb(1, 0.92, 0.23), opacity: 0.6, blendMode: BlendMode.Multiply });
      highlighted += 1;
    }
  });

  return { bytes: await out.save({ useObjectStreams: true }), pages: plan.pages.map((page) => page + 1), of: pages.length, highlighted };
}

/** "pp. 1, 7, 23 of 24" */
export function excerptLabel(excerpt: { pages: number[]; of: number }): string {
  return `excerpt: ${excerpt.pages.length === 1 ? "p." : "pp."} ${excerpt.pages.join(", ")} of ${excerpt.of}`;
}
