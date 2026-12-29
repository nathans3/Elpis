import "server-only";
import { readFileSync } from "node:fs";
import path from "node:path";
import fontkit from "@pdf-lib/fontkit";
import { PDFDocument, rgb, type PDFFont, type PDFImage, type PDFPage, type RGB } from "pdf-lib";
import type { DraftBlock, TextRun } from "@/lib/types";
import { exhibitListBlock, italicizeTerms, type AssembledPetition } from "./assemble";
import { prepareFigures, type PreparedFigure } from "./figures";

/**
 * Render the assembled petition to a US-Letter PDF styled like the reference
 * letter: an old-style serif body (Crimson Text, an open Minion-like face)
 * set justified at 11 pt; navy section headings and cyan Part headings;
 * blue exhibit and red table references; navy-headed zebra tables; display
 * pull quotes between rules; logos beside examples; and a centered grey running footer.
 *
 * The table of contents is laid out twice: the first pass records the page
 * of every heading, the second prints those pages (the TOC's own length does
 * not change between passes, so the numbers are exact).
 */

const PAGE_WIDTH = 612;
const PAGE_HEIGHT = 792;
const MARGIN_X = 56;
const MARGIN_TOP = 62;
const MARGIN_BOTTOM = 66;
const CONTENT_WIDTH = PAGE_WIDTH - MARGIN_X * 2;
const BODY = 11;
const LINE_GAP = 2.6;
const FIGURE_MAX_HEIGHT = 430;
const ASIDE_WIDTH = 150;
const ASIDE_HEIGHT = 110;
const ASIDE_GAP = 16;

const c = (r: number, g: number, b: number): RGB => rgb(r / 255, g / 255, b / 255);
const INK = c(44, 46, 53);
const NAVY = c(14, 54, 146);
const HEADER_NAVY = c(0, 31, 95);
const CYAN = c(0, 185, 242);
const LINK = c(0, 0, 255);
const TABLE_REF = c(192, 0, 0);
const ZEBRA = c(226, 226, 227);
const RULE = c(190, 194, 200);
const FOOTER_GREY = c(134, 137, 145);
const WHITE = c(255, 255, 255);

interface Fonts {
  regular: PDFFont;
  bold: PDFFont;
  italic: PDFFont;
  boldItalic: PDFFont;
  display: PDFFont;
}

interface Layout {
  doc: PDFDocument;
  fonts: Fonts;
  page: PDFPage;
  y: number;
  /** 1-based page index of the current page. */
  pageIndex: number;
  /** Page of each TOC entry, in TOC order (filled during layout). */
  headingPages: number[];
  charset: Set<number>;
  /** Embedded figures and logos by id, with their size in points. */
  figures: Map<string, { image: PDFImage; width: number; height: number }>;
  /** While set, every line and gap is painted on this background (panels). */
  panel: RGB | null;
  /** Journal titles set in italics. */
  terms: string[];
}

let fontBytes: Record<keyof Fonts, Buffer> | null = null;

function loadFontBytes(): Record<keyof Fonts, Buffer> {
  if (!fontBytes) {
    const dir = path.join(process.cwd(), "assets", "fonts");
    const read = (file: string) => readFileSync(path.join(dir, file));
    fontBytes = {
      regular: read("CrimsonText-Regular.ttf"),
      bold: read("CrimsonText-Bold.ttf"),
      italic: read("CrimsonText-Italic.ttf"),
      boldItalic: read("CrimsonText-BoldItalic.ttf"),
      display: read("AbrilFatface-Regular.ttf"),
    };
  }

  return fontBytes;
}

export async function renderPdf(petition: AssembledPetition): Promise<Buffer> {
  // Rasterize charts once; both layout passes embed the same bytes.
  const figures = prepareFigures(petition, {
    maxWidth: CONTENT_WIDTH,
    maxHeight: FIGURE_MAX_HEIGHT,
    asideBox: { maxWidth: ASIDE_WIDTH, maxHeight: ASIDE_HEIGHT },
  });
  const first = await layoutDocument(petition, null, figures);
  const second = await layoutDocument(petition, first.headingPages, figures);

  return Buffer.from(await second.doc.save());
}

/**
 * The page of every table-of-contents entry, in TOC order, as the PDF lays
 * the letter out. The DOCX uses these as its pre-filled page numbers.
 */
export async function tocPageNumbers(petition: AssembledPetition): Promise<number[]> {
  const figures = prepareFigures(petition, {
    maxWidth: CONTENT_WIDTH,
    maxHeight: FIGURE_MAX_HEIGHT,
    asideBox: { maxWidth: ASIDE_WIDTH, maxHeight: ASIDE_HEIGHT },
  });
  // The TOC's own length is the same in both passes, so one pass with page
  // numbers placeholders gives the final pages (see renderPdf).
  const first = await layoutDocument(petition, null, figures);
  const second = await layoutDocument(petition, first.headingPages, figures);

  return second.headingPages;
}

async function layoutDocument(
  petition: AssembledPetition,
  tocPages: number[] | null,
  prepared: Map<string, PreparedFigure>,
): Promise<Layout> {
  const doc = await PDFDocument.create();
  doc.registerFontkit(fontkit);
  doc.setTitle(petition.title);
  doc.setCreator("Elpis");
  const bytes = loadFontBytes();
  // Only the glyphs the letter uses are embedded.
  const embed = (data: Buffer) => doc.embedFont(data, { subset: true });
  const fonts: Fonts = {
    regular: await embed(bytes.regular),
    bold: await embed(bytes.bold),
    italic: await embed(bytes.italic),
    boldItalic: await embed(bytes.boldItalic),
    display: await embed(bytes.display),
  };
  const layout: Layout = {
    doc,
    fonts,
    page: doc.addPage([PAGE_WIDTH, PAGE_HEIGHT]),
    y: PAGE_HEIGHT - MARGIN_TOP,
    pageIndex: 1,
    headingPages: [],
    charset: new Set(fonts.regular.getCharacterSet()),
    figures: new Map(),
    panel: null,
    terms: petition.italicTerms ?? [],
  };

  for (const [id, figure] of prepared) {
    const image = figure.mime === "image/png" ? await doc.embedPng(figure.bytes) : await doc.embedJpg(figure.bytes);
    layout.figures.set(id, { image, width: figure.width, height: figure.height });
  }

  // --- Cover letter ---------------------------------------------------------
  const { cover } = petition;
  const plainLines = (lines: string[]) =>
    lines.forEach((line) => drawText(layout, [{ text: line }], { size: BODY, gap: 0.8, align: "left" }));

  plainLines(cover.letterhead.slice(0, -1));
  gap(layout, 12);
  plainLines(cover.letterhead.slice(-1));
  gap(layout, 14);
  plainLines(cover.addressee);
  gap(layout, 14);
  cover.reference.forEach((line) =>
    drawText(layout, [{ text: `${line.label}: ${line.value}`, bold: true }], { size: BODY, gap: 0.8, align: "left" }),
  );
  gap(layout, 14);
  // White background throughout (the reference's blue there was a highlight).
  drawText(layout, [{ text: cover.salutation }], { size: BODY, align: "left" });
  gap(layout, 5);
  cover.body.forEach((block) => drawBlock(layout, block));

  // --- Table of contents ------------------------------------------------------
  newPage(layout);
  drawText(layout, [{ text: "Table of Contents", bold: true }], { size: 18, align: "center", color: CYAN });
  gap(layout, 12);

  petition.toc.forEach((entry, index) => {
    const page = tocPages?.[index];

    if (!entry.label && /^Part \d/.test(entry.title)) {
      gap(layout, 12);
      drawText(layout, [{ text: entry.title, bold: true }], { size: 18, align: "center", color: CYAN });
      gap(layout, 8);
      return;
    }

    const style =
      entry.level === 1
        ? { font: fonts.bold, color: NAVY, indent: 0 }
        : entry.level === 2
          ? { font: fonts.boldItalic, color: INK, indent: 12 }
          : { font: fonts.bold, color: INK, indent: 24 };

    if (entry.level === 1 && index > 0) {
      gap(layout, 6);
    }

    drawTocLine(layout, `${entry.label ? `${entry.label} ` : ""}${entry.title}`, page === undefined ? "" : String(page), {
      ...style,
      size: 10.5,
    });
  });

  // --- Sections -----------------------------------------------------------------
  newPage(layout);

  for (const section of petition.sections) {
    if (section.partHeading) {
      ensureSpace(layout, 90);
      gap(layout, 16);
      markHeading(layout);
      drawText(layout, [{ text: section.partHeading, bold: true }], { size: 18, align: "center", color: CYAN });
      gap(layout, 10);
    }

    ensureSpace(layout, 60);
    gap(layout, 6);
    markHeading(layout);
    const heading = section.basisCitation
      ? `(${section.label}) ${section.title} [${section.basisCitation}]`
      : `(${section.label}) ${section.title}`;
    drawText(layout, [{ text: heading, bold: true }], { size: 12, align: "left", color: NAVY });
    gap(layout, 4);

    section.blocks.forEach((block) => drawBlock(layout, block));
    gap(layout, 8);
  }

  // --- Closing ---------------------------------------------------------------
  for (const [title, blocks] of [
    ["Conclusion", petition.conclusion],
    ["Acknowledgements", petition.acknowledgements],
    ...petition.appendices.map((appendix) => [appendix.title, appendix.blocks] as const),
  ] as const) {
    ensureSpace(layout, 60);
    gap(layout, 10);
    markHeading(layout);
    drawText(layout, [{ text: title, bold: true }], { size: 12, align: "left", color: NAVY });
    gap(layout, 4);
    blocks.forEach((block) => drawBlock(layout, block));
  }

  ensureSpace(layout, 60);
  gap(layout, 10);
  markHeading(layout);
  drawText(layout, [{ text: "Exhibits", bold: true }], { size: 12, align: "left", color: NAVY });
  gap(layout, 4);

  if (petition.exhibitIndex.length > 0) {
    drawBlock(layout, exhibitListBlock(petition));
  }

  stampFooters(layout, petition.footer);

  return layout;
}

/** Record the page of the next TOC entry. */
function markHeading(layout: Layout): void {
  layout.headingPages.push(layout.pageIndex);
}

function drawBlock(layout: Layout, block: DraftBlock): void {
  switch (block.kind) {
    case "heading": {
      // Keep a heading with at least a few lines of what follows.
      ensureSpace(layout, 90);
      gap(layout, 7);

      if (block.label) {
        markHeading(layout);
      }

      // "(I.A)"-style subsections: bold italic; "(IV.B1)" items: bold roman.
      const item = block.label ? /\d\)$/.test(block.label) : false;
      const subsection = block.label && !item;
      const runs: TextRun[] = block.label
        ? [{ text: `${block.label} `, bold: true, italic: Boolean(subsection) }, { text: block.text, bold: true, italic: Boolean(subsection) }]
        : italicizeTerms(exampleHeadingRuns(block.text), layout.terms);
      drawText(layout, runs, { size: subsection ? 12 : 11, align: "left" });
      gap(layout, 3);

      return;
    }
    case "paragraph": {
      const runs = italicizeTerms(block.runs, layout.terms);

      if (block.aside && layout.figures.has(asideId(block.aside.storagePath))) {
        drawAsideParagraph(layout, runs, asideId(block.aside.storagePath));
      } else if (block.icon === "approved") {
        drawApprovedParagraph(layout, runs);
      } else {
        drawText(layout, runs, { size: BODY });
      }

      gap(layout, 6);

      return;
    }
    case "pullquote":
      drawPullQuote(layout, block.runs);

      return;
    case "bullets":
      for (const item of block.items) {
        drawText(layout, italicizeTerms(item, layout.terms), { size: BODY, indent: 22, bullet: "•" });
        gap(layout, 2);
      }
      gap(layout, 4);

      return;
    case "table":
      drawTable(layout, block);

      return;
    case "figure": {
      const embedded = layout.figures.get(block.figure.id);

      if (embedded) {
        ensureSpace(layout, embedded.height + 40);
        gap(layout, 8);
        layout.page.drawImage(embedded.image, {
          x: MARGIN_X + (CONTENT_WIDTH - embedded.width) / 2,
          y: layout.y - embedded.height,
          width: embedded.width,
          height: embedded.height,
        });
        gap(layout, embedded.height + 8);
      }

      drawText(layout, figureCaptionRuns(block.figure.caption), { size: BODY, align: "left" });
      gap(layout, 10);

      return;
    }
  }
}

/** "Example 2: Microbiology" -> bold label; the rest keeps its own styling. */
function exampleHeadingRuns(text: string): TextRun[] {
  return [{ text, bold: true }];
}

/** "Figure 3: Caption" -> bold-italic label, italic caption (as in the reference). */
function figureCaptionRuns(caption: string): TextRun[] {
  const match = /^(Figure \d+:)\s*(.*)$/s.exec(caption);

  return match
    ? [{ text: `${match[1]} `, bold: true, italic: true }, { text: match[2]!, italic: true }]
    : [{ text: caption, italic: true }];
}

export function asideId(storagePath: string): string {
  return `aside:${storagePath}`;
}

// --- Text layout ------------------------------------------------------------------

interface DrawOpts {
  size: number;
  font?: PDFFont;
  indent?: number;
  rightIndent?: number;
  /** Extra space between lines (default LINE_GAP). */
  gap?: number;
  bullet?: string;
  /** Body text is justified; headings and labels are left or centered. */
  align?: "justify" | "left" | "center";
  color?: RGB;
}

interface Token {
  text: string;
  font: PDFFont;
  color: RGB;
  size: number;
  newline?: boolean;
}

interface Line {
  tokens: Token[];
  width: number;
  /** Last line of a paragraph (or before a forced break): never justified. */
  last: boolean;
}

function fontFor(layout: Layout, run: TextRun, base: PDFFont): PDFFont {
  const { fonts } = layout;
  const bold = run.bold || base === fonts.bold || base === fonts.boldItalic;
  const italic = run.italic || base === fonts.italic || base === fonts.boldItalic;

  return bold && italic ? fonts.boldItalic : bold ? fonts.bold : italic ? fonts.italic : base === fonts.display ? base : fonts.regular;
}

function colorFor(run: TextRun, fallback: RGB): RGB {
  if (run.exhibitRef && run.exhibitRef.length > 0) {
    return LINK;
  }

  if (run.refKind) {
    return TABLE_REF;
  }

  return fallback;
}

const TRANSLITERATIONS: Record<string, string> = {
  "‐": "-",
  "‑": "-",
  "‒": "-",
  "−": "-",
  "′": "'",
  "″": '"',
  "→": "->",
  "←": "<-",
  "≥": ">=",
  "≤": "<=",
  "≈": "~",
  "≠": "!=",
  "\u00a0": " ",
  "\u2009": " ",
  "\u202f": " ",
  "≰": "!<=",
  α: "alpha",
  β: "beta",
  γ: "gamma",
  δ: "delta",
  ε: "epsilon",
  ζ: "zeta",
  η: "eta",
  θ: "theta",
  κ: "kappa",
  λ: "lambda",
  μ: "µ",
  ν: "nu",
  π: "pi",
  ρ: "rho",
  σ: "sigma",
  τ: "tau",
  φ: "phi",
  χ: "chi",
  ψ: "psi",
  ω: "omega",
  Δ: "Delta",
  Ω: "Omega",
};

/** Make text drawable with the embedded font's character set. */
function encodable(layout: Layout, text: string): string {
  let out = "";

  for (const char of text) {
    const code = char.codePointAt(0)!;

    if (layout.charset.has(code)) {
      out += char;
      continue;
    }

    const mapped = TRANSLITERATIONS[char];

    if (mapped !== undefined) {
      out += mapped;
      continue;
    }

    const base = char.normalize("NFKD").replace(/[̀-ͯ]/g, "");

    out += base && [...base].every((ch) => layout.charset.has(ch.codePointAt(0)!)) ? base : "?";
  }

  return out;
}

/** Break runs into lines that fit `maxWidth`. "\n" forces a break. */
function wrapRuns(layout: Layout, runs: TextRun[], opts: DrawOpts, maxWidth: number): Line[] {
  const base = opts.font ?? layout.fonts.regular;
  const tokens: Token[] = [];

  for (const run of runs) {
    const font = fontFor(layout, run, base);
    const color = colorFor(run, opts.color ?? INK);
    // Split before encoding: "\n" is not in the font's character set.
    run.text
      .split("\n")
      .map((line) => encodable(layout, line))
      .forEach((line, index) => {
        if (index > 0) {
          tokens.push({ text: "", font, color, size: opts.size, newline: true });
        }

        for (const piece of line.split(/(\s+)/).filter((p) => p.length > 0)) {
          tokens.push({ text: piece, font, color, size: opts.size });
        }
      });
  }

  // Pieces from different runs with no space between them ("[" + "Exhibit 4"
  // + "]") form one word: a line never breaks inside it.
  const units: Token[][] = [];

  for (const token of tokens) {
    const last = units[units.length - 1];
    const glue =
      last !== undefined &&
      !token.newline &&
      !/^\s+$/.test(token.text) &&
      !last[last.length - 1]!.newline &&
      !/^\s+$/.test(last[last.length - 1]!.text);

    if (glue) {
      last.push(token);
    } else {
      units.push([token]);
    }
  }

  const lines: Line[] = [];
  let current: Token[] = [];
  let width = 0;
  const flush = (last: boolean) => {
    // Trailing spaces never count toward the line.
    while (current.length > 0 && /^\s+$/.test(current[current.length - 1]!.text)) {
      width -= tokenWidth(current.pop()!);
    }

    lines.push({ tokens: current, width, last });
    current = [];
    width = 0;
  };

  for (const unit of units) {
    if (unit[0]!.newline) {
      flush(true);
      continue;
    }

    const isSpace = unit.length === 1 && /^\s+$/.test(unit[0]!.text);
    const unitWidth = unit.reduce((sum, token) => sum + tokenWidth(token), 0);

    if (width + unitWidth > maxWidth && current.length > 0) {
      flush(false);

      if (isSpace) {
        continue;
      }
    }

    if (current.length === 0 && isSpace) {
      continue;
    }

    current.push(...unit);
    width += unitWidth;
  }

  if (current.length > 0 || lines.length === 0) {
    flush(true);
  }

  return lines;
}

function tokenWidth(token: Token): number {
  return token.font.widthOfTextAtSize(token.text, token.size);
}

/** Draw one prepared line at (x, y), justified or aligned within `width`. */
function drawLine(layout: Layout, line: Line, x: number, y: number, width: number, align: DrawOpts["align"]): void {
  const spaces = line.tokens.filter((token) => /^\s+$/.test(token.text)).length;
  const justify = align === "justify" && !line.last && spaces > 0;
  const extra = justify ? (width - line.width) / spaces : 0;
  let cursor = align === "center" ? x + (width - line.width) / 2 : x;

  for (const token of line.tokens) {
    if (/^\s+$/.test(token.text)) {
      cursor += tokenWidth(token) + extra;
      continue;
    }

    layout.page.drawText(token.text, { x: cursor, y, size: token.size, font: token.font, color: token.color });
    cursor += tokenWidth(token);
  }
}

/** Running text: wraps, justifies, paginates and paints panels. */
function drawText(layout: Layout, runs: TextRun[], opts: DrawOpts): void {
  const indent = opts.indent ?? 0;
  const maxWidth = CONTENT_WIDTH - indent - (opts.rightIndent ?? 0);
  const lineHeight = opts.size + (opts.gap ?? LINE_GAP);
  const lines = wrapRuns(layout, runs, opts, maxWidth);

  lines.forEach((line, index) => {
    ensureSpace(layout, lineHeight);
    paint(layout, lineHeight);
    layout.y -= lineHeight;
    const baseline = layout.y + (opts.gap ?? LINE_GAP) / 2 + 1;

    if (opts.bullet && index === 0) {
      layout.page.drawText(opts.bullet, { x: MARGIN_X + indent - 13, y: baseline, size: opts.size, font: layout.fonts.regular, color: INK });
    }

    drawLine(layout, line, MARGIN_X + indent, baseline, maxWidth, opts.align ?? "justify");
  });
}

/** A paragraph with a logo on the left and a thin rule between them (reference style). */
function drawAsideParagraph(layout: Layout, runs: TextRun[], id: string): void {
  const logo = layout.figures.get(id)!;
  const indent = ASIDE_WIDTH + ASIDE_GAP * 2;
  const lineHeight = BODY + LINE_GAP;
  const lines = wrapRuns(layout, runs, { size: BODY }, CONTENT_WIDTH - indent);
  const textHeight = lines.length * lineHeight;
  const blockHeight = Math.max(textHeight, logo.height + 8);

  // Keep logo and text together when they fit on a page.
  if (blockHeight < PAGE_HEIGHT - MARGIN_TOP - MARGIN_BOTTOM) {
    ensureSpace(layout, blockHeight);
  }

  const top = layout.y;
  layout.page.drawImage(logo.image, {
    x: MARGIN_X + (ASIDE_WIDTH - logo.width) / 2,
    y: top - (blockHeight + logo.height) / 2,
    width: logo.width,
    height: logo.height,
  });
  const ruleX = MARGIN_X + ASIDE_WIDTH + ASIDE_GAP;
  const pageAtStart = layout.pageIndex;

  drawText(layout, runs, { size: BODY, indent });

  if (layout.pageIndex === pageAtStart) {
    layout.page.drawLine({ start: { x: ruleX, y: top - 2 }, end: { x: ruleX, y: Math.min(layout.y, top - blockHeight) }, thickness: 0.6, color: RULE });
  }

  layout.y = Math.min(layout.y, top - blockHeight);
}

/** The concluding sentence of a criterion, with the reference's "approved" icon at right. */
function drawApprovedParagraph(layout: Layout, runs: TextRun[]): void {
  const iconBox = 46;
  ensureSpace(layout, iconBox + 6);
  const top = layout.y;
  drawText(layout, runs, { size: BODY, rightIndent: iconBox + 18, align: "left" });
  const bottom = Math.min(layout.y, top - iconBox);
  const cx = PAGE_WIDTH - MARGIN_X - iconBox / 2;
  const cy = (top + bottom) / 2;
  const r = 17;

  layout.page.drawLine({ start: { x: cx - iconBox / 2 - 6, y: top }, end: { x: cx - iconBox / 2 - 6, y: bottom }, thickness: 0.6, color: RULE });
  layout.page.drawCircle({ x: cx, y: cy, size: r, color: CYAN });
  // A bold check mark inside the circle.
  layout.page.drawLine({ start: { x: cx - 8, y: cy + 0.5 }, end: { x: cx - 2.5, y: cy - 6 }, thickness: 3.2, color: WHITE });
  layout.page.drawLine({ start: { x: cx - 2.5, y: cy - 6 }, end: { x: cx + 8.5, y: cy + 7 }, thickness: 3.2, color: WHITE });
  layout.y = bottom;
}

/** Display pull quote between two navy rules; quote marks in cyan. */
function drawPullQuote(layout: Layout, runs: TextRun[]): void {
  const text = runs.map((run) => run.text).join("").trim().replace(/^[“"]\s*|\s*[”"]$/g, "");
  const size = 17;
  const lines = wrapRuns(layout, [{ text: `“${text}”` }], { size, font: layout.fonts.display, color: NAVY }, CONTENT_WIDTH - 40);
  const height = lines.length * (size + 6) + 34;

  ensureSpace(layout, height);
  gap(layout, 8);
  const rule = (y: number) =>
    layout.page.drawLine({ start: { x: MARGIN_X + 10, y }, end: { x: PAGE_WIDTH - MARGIN_X - 10, y }, thickness: 1.4, color: NAVY });
  rule(layout.y);
  gap(layout, 10);

  for (const line of lines) {
    layout.y -= size + 6;
    // Quote marks in cyan, as in the reference.
    line.tokens = line.tokens.flatMap((token) => {
      const parts: Token[] = [];
      let body = token.text;

      if (body.startsWith("“")) {
        parts.push({ ...token, text: "“", color: CYAN });
        body = body.slice(1);
      }

      const closes = body.endsWith("”");
      body = closes ? body.slice(0, -1) : body;

      if (body) {
        parts.push({ ...token, text: body });
      }

      if (closes) {
        parts.push({ ...token, text: "”", color: CYAN });
      }

      return parts;
    });
    drawLine(layout, line, MARGIN_X + 20, layout.y + 3, CONTENT_WIDTH - 40, "center");
  }

  gap(layout, 12);
  rule(layout.y);
  gap(layout, 14);
}

/** One TOC line: title (wrapped) with dot leaders and the page number. */
function drawTocLine(
  layout: Layout,
  title: string,
  page: string,
  opts: { indent: number; font: PDFFont; size: number; color: RGB },
): void {
  const numberWidth = 26;
  const maxWidth = CONTENT_WIDTH - opts.indent - numberWidth;
  const lines = wrapRuns(layout, [{ text: title }], { size: opts.size, font: opts.font, color: opts.color }, maxWidth);
  const lineHeight = opts.size + 4.5;

  lines.forEach((line, index) => {
    ensureSpace(layout, lineHeight);
    layout.y -= lineHeight;
    // Continuation lines are indented a little, as in the reference.
    const x = MARGIN_X + opts.indent + (index > 0 ? 18 : 0);
    drawLine(layout, line, x, layout.y, maxWidth, "left");

    if (index === lines.length - 1 && page) {
      const numberX = PAGE_WIDTH - MARGIN_X - layout.fonts.regular.widthOfTextAtSize(page, opts.size);
      const dotsStart = x + line.width + 4;
      const dot = layout.fonts.regular.widthOfTextAtSize(".", opts.size) + 1.2;
      const count = Math.max(0, Math.floor((numberX - 4 - dotsStart) / dot));

      for (let i = 0; i < count; i += 1) {
        layout.page.drawText(".", { x: dotsStart + i * dot, y: layout.y, size: opts.size, font: layout.fonts.regular, color: opts.color });
      }

      layout.page.drawText(page, { x: numberX, y: layout.y, size: opts.size, font: layout.fonts.regular, color: opts.color });
    }
  });
}

// --- Tables -------------------------------------------------------------------------

function drawTable(layout: Layout, block: Extract<DraftBlock, { kind: "table" }>): void {
  const size = 10;
  const cols = block.table.headers.length;
  const pad = 4;
  const lineHeight = size + 2.4;
  const headerRuns: TextRun[][] = block.table.headers.map((header) => [{ text: header, bold: true }]);
  const widths = columnWidths(layout, [block.table.headers, ...block.table.rows.map((row) => row.map((cell) => cell.map((run) => run.text).join("")))], cols, size, pad);

  const wrapRow = (cells: TextRun[][], isHeader: boolean) =>
    cells.map((cell, col) =>
      wrapRuns(layout, isHeader ? cell : italicizeTerms(cell, layout.terms), { size, color: isHeader ? WHITE : INK }, (widths[col] ?? 0) - pad * 2),
    );
  const heightOf = (wrapped: ReturnType<typeof wrapRow>) =>
    Math.max(1, ...wrapped.map((lines) => lines.length)) * lineHeight + pad * 2;
  const rowHeights = block.table.rows.map((row) => heightOf(wrapRow(row, false)));

  const drawRow = (cells: TextRun[][], kind: "header" | "even" | "odd"): void => {
    const isHeader = kind === "header";
    const wrapped = wrapRow(cells, isHeader);
    const rowHeight = heightOf(wrapped);

    // A table that runs onto a new page repeats its header row, as in the reference.
    if (!isHeader && layout.y - rowHeight < MARGIN_BOTTOM) {
      newPage(layout);
      drawRow(headerRuns, "header");
    }

    ensureSpace(layout, rowHeight);
    const top = layout.y;
    layout.y -= rowHeight;
    const fill = isHeader ? HEADER_NAVY : kind === "odd" ? ZEBRA : null;

    if (fill) {
      layout.page.drawRectangle({ x: MARGIN_X, y: layout.y, width: CONTENT_WIDTH, height: rowHeight, color: fill });
    }

    for (let col = 0, x = MARGIN_X; col < cols; x += widths[col] ?? 0, col += 1) {
      (wrapped[col] ?? []).forEach((line, index) => {
        drawLine(layout, line, x + pad, top - pad - (index + 1) * lineHeight + 2.6, (widths[col] ?? 0) - pad * 2, isHeader ? "center" : "left");
      });
    }
  };

  // Never start a table with its header and a single row at the foot of a page.
  const headerHeight = heightOf(wrapRow(headerRuns, true));
  const opening = (block.table.caption ? 30 : 0) + headerHeight + (rowHeights[0] ?? 0) + (rowHeights.length > 1 ? (rowHeights[1] ?? 0) : 0);

  if (layout.y - opening < MARGIN_BOTTOM && layout.y - (block.table.caption ? 30 : 0) - headerHeight - (rowHeights[0] ?? 0) >= MARGIN_BOTTOM) {
    newPage(layout);
  }

  if (block.table.caption) {
    ensureSpace(layout, 54);
    gap(layout, 2);
    drawText(layout, italicizeTerms([{ text: block.table.caption, bold: true }], layout.terms), { size: BODY, align: "left" });
    gap(layout, 3);
  }

  drawRow(headerRuns, "header");
  const last = block.table.rows.length - 1;
  block.table.rows.forEach((row, index) => {
    // Never leave the last row alone on a new page: carry the one before it too.
    if (
      last >= 2 &&
      index === last - 1 &&
      layout.y - (rowHeights[index] ?? 0) >= MARGIN_BOTTOM &&
      layout.y - (rowHeights[index] ?? 0) - (rowHeights[last] ?? 0) < MARGIN_BOTTOM
    ) {
      newPage(layout);
      drawRow(headerRuns, "header");
    }

    drawRow(row, index % 2 === 1 ? "odd" : "even");
  });
  layout.page.drawLine({ start: { x: MARGIN_X, y: layout.y }, end: { x: MARGIN_X + CONTENT_WIDTH, y: layout.y }, thickness: 0.6, color: RULE });
  gap(layout, 10);
}

/**
 * Column widths that follow the content: short columns ("No", "Pg.no") stay
 * narrow and text columns get the room. Every column is at least as wide as
 * its longest word (up to a cap), and the total is the text width.
 */
function columnWidths(layout: Layout, rows: string[][], cols: number, size: number, pad: number): number[] {
  const measure = (text: string, bold: boolean) =>
    (bold ? layout.fonts.bold : layout.fonts.regular).widthOfTextAtSize(encodable(layout, text), size);
  const minW: number[] = [];
  const natW: number[] = [];

  for (let col = 0; col < cols; col += 1) {
    let longestWord = 0;
    let longestText = 0;

    rows.forEach((row, r) => {
      const text = row[col] ?? "";
      longestText = Math.max(longestText, ...text.split("\n").map((line) => measure(line, r === 0)));
      longestWord = Math.max(longestWord, ...text.split(/\s+/).map((word) => measure(word, r === 0)));
    });

    // Short cells ("Pub No. 1", "Exhibit 20") never wrap.
    minW.push(Math.max(Math.min(longestWord, 110), Math.min(longestText, 78)) + pad * 2);
    natW.push(Math.max(longestText, 1) + pad * 2);
  }

  const total = natW.reduce((a, b) => a + b, 0);

  if (total <= CONTENT_WIDTH) {
    return natW.map((w) => (w / total) * CONTENT_WIDTH);
  }

  const minTotal = minW.reduce((a, b) => a + b, 0);

  if (minTotal >= CONTENT_WIDTH) {
    return minW.map((w) => (w / minTotal) * CONTENT_WIDTH);
  }

  const slack = natW.map((w, col) => Math.max(0, w - minW[col]!));
  const slackTotal = slack.reduce((a, b) => a + b, 0) || 1;

  return minW.map((w, col) => w + ((CONTENT_WIDTH - minTotal) * slack[col]!) / slackTotal);
}

// --- Page flow ------------------------------------------------------------------------

/** Paint the active panel behind the next `height` points of the column. */
function paint(layout: Layout, height: number): void {
  if (layout.panel && height > 0) {
    // Strips overlap by a hair so no seams show between lines.
    layout.page.drawRectangle({ x: MARGIN_X - 8, y: layout.y - height - 0.4, width: CONTENT_WIDTH + 16, height: height + 0.8, color: layout.panel });
  }
}

function gap(layout: Layout, amount: number): void {
  if (layout.y - amount < MARGIN_BOTTOM) {
    newPage(layout);
    return;
  }

  paint(layout, amount);
  layout.y -= amount;
}

function newPage(layout: Layout): void {
  layout.page = layout.doc.addPage([PAGE_WIDTH, PAGE_HEIGHT]);
  layout.pageIndex += 1;
  layout.y = PAGE_HEIGHT - MARGIN_TOP;
}

function ensureSpace(layout: Layout, needed: number): void {
  if (layout.y - needed >= MARGIN_BOTTOM) {
    return;
  }

  newPage(layout);
}

/** Centered grey footer with the page number at the right margin. */
function stampFooters(layout: Layout, footer: string): void {
  const pages = layout.doc.getPages();
  const label = encodable(layout, footer);
  const size = 10;
  const labelWidth = layout.fonts.regular.widthOfTextAtSize(label, size);

  pages.forEach((page, index) => {
    const number = String(index + 1);
    const y = 34;
    page.drawText(label, { x: (PAGE_WIDTH - labelWidth) / 2, y, size, font: layout.fonts.regular, color: FOOTER_GREY });
    page.drawText(number, {
      x: PAGE_WIDTH - MARGIN_X - layout.fonts.regular.widthOfTextAtSize(number, 11),
      y,
      size: 11,
      font: layout.fonts.regular,
      color: INK,
    });
  });
}
