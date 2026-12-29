import "server-only";
import { readFileSync } from "node:fs";
import path from "node:path";
import {
  AlignmentType,
  Bookmark,
  BorderStyle,
  Document,
  Footer,
  HeadingLevel,
  ImageRun,
  InternalHyperlink,
  LeaderType,
  Packer,
  PageBreak,
  PageNumber,
  Paragraph,
  ShadingType,
  SimpleField,
  Tab,
  Table,
  TableCell,
  TableRow,
  TabStopType,
  TextRun as DocxTextRun,
  VerticalAlign,
  WidthType,
} from "docx";
import { Resvg } from "@resvg/resvg-js";
import type { DraftBlock, TextRun } from "@/lib/types";
import { exhibitListBlock, italicizeTerms, type AssembledPetition } from "./assemble";
import { prepareFigures, type PreparedFigure } from "./figures";
import { tocPageNumbers } from "./pdf";

/**
 * Render the assembled petition to DOCX in the reference letter's style (see
 * pdf.ts): Crimson Text body (embedded) at 11 pt, navy section headings,
 * cyan Part headings, blue exhibit / red table references, navy-headed zebra
 * tables, display pull quotes between rules, logos beside
 * examples, the "approved" icon and a centered grey footer. The table of
 * contents is a Word field, refreshed when the file opens.
 */

/** Text width with 0.78 in side margins, in points. */
const TEXT_WIDTH_PT = 500;
const FIGURE_MAX_HEIGHT_PT = 430;
const ASIDE_BOX = { maxWidth: 150, maxHeight: 110 };

const INK = "2C2E35";
const NAVY = "0E3692";
const HEADER_NAVY = "001F5F";
const CYAN = "00B9F2";
const LINK = "0000FF";
const TABLE_REF = "C00000";
const ZEBRA = "E2E2E3";
const RULE = "BEC2C8";
const FOOTER_GREY = "868991";
const BODY_FONT = "Crimson Text";
const DISPLAY_FONT = "Abril Fatface";

const NO_BORDER = { style: BorderStyle.NONE, size: 0, color: "FFFFFF" };
const NO_BORDERS = { top: NO_BORDER, bottom: NO_BORDER, left: NO_BORDER, right: NO_BORDER };

interface Context {
  figures: Map<string, PreparedFigure>;
  terms: string[];
  /** Bookmark id for the next table-of-contents heading (same order as petition.toc). */
  nextBookmark: () => string;
}

export async function renderDocx(petition: AssembledPetition): Promise<Buffer> {
  const ctx: Context = {
    figures: prepareFigures(petition, { maxWidth: TEXT_WIDTH_PT, maxHeight: FIGURE_MAX_HEIGHT_PT, asideBox: ASIDE_BOX }),
    terms: petition.italicTerms ?? [],
    nextBookmark: (() => {
      let index = 0;

      return () => `toc_${index++}`;
    })(),
  };
  const children: (Paragraph | Table)[] = [];
  // Pre-filled page numbers (from the PDF's layout) so the contents page is
  // complete in any viewer; Word recalculates them when it updates fields.
  const pages = await tocPageNumbers(petition);
  const mark = (runs: DocxTextRun[]) => [new Bookmark({ id: ctx.nextBookmark(), children: runs })];
  const { cover } = petition;
  const line = (text: string, bold = false, after = 0) =>
    new Paragraph({ spacing: { after }, children: [new DocxTextRun({ text, bold })] });

  cover.letterhead.slice(0, -1).forEach((text) => children.push(line(text)));
  children.push(line("", false, 120), line(cover.letterhead[cover.letterhead.length - 1] ?? "", false, 240));
  cover.addressee.forEach((text) => children.push(line(text)));
  children.push(line("", false, 120));
  cover.reference.forEach((entry) => children.push(line(`${entry.label}: ${entry.value}`, true)));
  children.push(line("", false, 160));

  children.push(new Paragraph({ children: [new DocxTextRun(cover.salutation)] }));
  cover.body.forEach((block) => children.push(...renderBlock(block, ctx)));

  children.push(new Paragraph({ children: [new PageBreak()] }));
  children.push(centered("Table of Contents", CYAN, 36));
  children.push(...tocParagraphs(petition, pages));
  children.push(new Paragraph({ children: [new PageBreak()] }));

  for (const section of petition.sections) {
    if (section.partHeading) {
      children.push(
        new Paragraph({
          heading: HeadingLevel.HEADING_1,
          alignment: AlignmentType.CENTER,
          spacing: { before: 360, after: 200 },
          children: mark([new DocxTextRun({ text: section.partHeading, color: CYAN, size: 36 })]),
        }),
      );
    }

    const heading = section.basisCitation
      ? `(${section.label}) ${section.title} [${section.basisCitation}]`
      : `(${section.label}) ${section.title}`;
    children.push(new Paragraph({ heading: HeadingLevel.HEADING_1, children: mark([new DocxTextRun(heading)]) }));
    section.blocks.forEach((block) => children.push(...renderBlock(block, ctx)));
  }

  for (const [title, blocks] of [
    ["Conclusion", petition.conclusion],
    ["Acknowledgements", petition.acknowledgements],
    ...petition.appendices.map((appendix) => [appendix.title, appendix.blocks] as const),
  ] as const) {
    children.push(new Paragraph({ heading: HeadingLevel.HEADING_1, children: mark([new DocxTextRun({ text: title, color: NAVY })]) }));
    blocks.forEach((block) => children.push(...renderBlock(block, ctx)));
  }

  children.push(new Paragraph({ heading: HeadingLevel.HEADING_1, children: mark([new DocxTextRun("Exhibits")]) }));

  if (petition.exhibitIndex.length > 0) {
    children.push(...renderBlock(exhibitListBlock(petition), ctx));
  }

  const doc = new Document({
    creator: "Elpis",
    title: petition.title,
    features: { updateFields: true },
    fonts: embeddedFonts(),
    styles: {
      default: {
        document: {
          run: { font: BODY_FONT, size: 22, color: INK },
          paragraph: { spacing: { after: 120, line: 264 }, alignment: AlignmentType.JUSTIFIED },
        },
        heading1: {
          run: { font: BODY_FONT, size: 24, bold: true, color: NAVY },
          paragraph: { spacing: { before: 240, after: 120 }, alignment: AlignmentType.LEFT, keepNext: true },
        },
        heading2: {
          run: { font: BODY_FONT, size: 24, bold: true, italics: true, color: INK },
          paragraph: { spacing: { before: 200, after: 80 }, alignment: AlignmentType.LEFT, keepNext: true },
        },
        heading3: {
          run: { font: BODY_FONT, size: 22, bold: true, color: INK },
          paragraph: { spacing: { before: 160, after: 80 }, alignment: AlignmentType.LEFT, keepNext: true },
        },
      },
    },
    sections: [
      {
        properties: { page: { margin: { left: 1123, right: 1123, top: 1240, bottom: 1320 } } },
        footers: {
          default: new Footer({
            children: [
              new Paragraph({
                tabStops: [
                  { type: TabStopType.CENTER, position: 5000 },
                  { type: TabStopType.RIGHT, position: 10000 },
                ],
                children: [
                  new DocxTextRun({ children: [new Tab(), petition.footer], size: 20, color: FOOTER_GREY }),
                  new DocxTextRun({ children: [new Tab(), PageNumber.CURRENT], size: 22, color: INK }),
                ],
              }),
            ],
          }),
        },
        children,
      },
    ],
  });

  return Packer.toBuffer(doc);
}

let fontCache: { name: string; data: Buffer }[] | null = null;

/** Crimson Text and Abril Fatface (SIL OFL) travel inside the file. */
function embeddedFonts(): { name: string; data: Buffer }[] {
  if (!fontCache) {
    const dir = path.join(process.cwd(), "assets", "fonts");
    fontCache = [
      { name: BODY_FONT, data: readFileSync(path.join(dir, "CrimsonText-Regular.ttf")) },
      { name: DISPLAY_FONT, data: readFileSync(path.join(dir, "AbrilFatface-Regular.ttf")) },
    ];
  }

  return fontCache;
}

/**
 * The contents page as real lines (not an empty Word field): each entry links
 * to its heading, with dot leaders and a PAGEREF page number pre-filled from
 * the PDF layout. Styled like the reference: navy sections, bold-italic
 * subsections, bold items, large cyan Part headings.
 */
function tocParagraphs(petition: AssembledPetition, pages: number[]): Paragraph[] {
  return petition.toc.map((entry, index) => {
    const id = `toc_${index}`;

    if (!entry.label && /^Part \d/.test(entry.title)) {
      return new Paragraph({
        alignment: AlignmentType.CENTER,
        spacing: { before: 280, after: 160 },
        children: [new InternalHyperlink({ anchor: id, children: [new DocxTextRun({ text: entry.title, bold: true, color: CYAN, size: 36 })] })],
      });
    }

    const style =
      entry.level === 1
        ? { color: NAVY, italics: false, indent: 0, before: 120 }
        : entry.level === 2
          ? { color: INK, italics: true, indent: 240, before: 0 }
          : { color: INK, italics: false, indent: 480, before: 0 };
    const text = `${entry.label ? `${entry.label} ` : ""}${entry.title}`;

    return new Paragraph({
      alignment: AlignmentType.LEFT,
      spacing: { before: style.before, after: 40 },
      indent: { left: style.indent, hanging: 0 },
      tabStops: [{ type: TabStopType.RIGHT, position: 10000, leader: LeaderType.DOT }],
      children: [
        new InternalHyperlink({
          anchor: id,
          children: [new DocxTextRun({ text, bold: true, italics: style.italics, color: style.color, size: 21 })],
        }),
        new DocxTextRun({ children: [new Tab()], color: style.color, size: 21 }),
        new SimpleField(`PAGEREF ${id} \\h`, String(pages[index] ?? "")),
      ],
    });
  });
}

function centered(text: string, color: string, size: number): Paragraph {
  return new Paragraph({
    alignment: AlignmentType.CENTER,
    spacing: { before: 120, after: 240 },
    children: [new DocxTextRun({ text, bold: true, color, size })],
  });
}

function renderBlock(block: DraftBlock, ctx: Context): (Paragraph | Table)[] {
  switch (block.kind) {
    case "heading": {
      // "(I.A)" subsections: bold italic; "(IV.B1)" items and examples: bold.
      const item = block.label ? /\d\)$/.test(block.label) : true;
      const level = block.label && !item ? HeadingLevel.HEADING_2 : block.label ? HeadingLevel.HEADING_3 : undefined;
      const runs = block.label
        ? [new Bookmark({ id: ctx.nextBookmark(), children: [new DocxTextRun(`${block.label} ${block.text}`)] })]
        : italicizeTerms([{ text: block.text, bold: true }], ctx.terms).flatMap((run) => toDocxRuns(run));

      return [
        new Paragraph({
          heading: level,
          alignment: AlignmentType.LEFT,
          keepNext: true,
          spacing: level ? undefined : { before: 160, after: 60 },
          children: runs,
        }),
      ];
    }
    case "paragraph": {
      const runs = italicizeTerms(block.runs, ctx.terms).flatMap((run) => toDocxRuns(run));
      const aside = block.aside ? ctx.figures.get(`aside:${block.aside.storagePath}`) : undefined;

      if (aside) {
        return [sideBySide(imageParagraph(aside), new Paragraph({ children: runs }), "left")];
      }

      if (block.icon === "approved") {
        return [sideBySide(new Paragraph({ alignment: AlignmentType.LEFT, children: runs }), approvedIcon(), "right")];
      }

      return [new Paragraph({ children: runs })];
    }
    case "pullquote": {
      const text = block.runs.map((run) => run.text).join("").trim().replace(/^[“"]\s*|\s*[”"]$/g, "");
      const rule = { style: BorderStyle.SINGLE, size: 12, color: NAVY, space: 8 };

      return [
        new Paragraph({
          alignment: AlignmentType.CENTER,
          spacing: { before: 200, after: 240 },
          border: { top: rule, bottom: rule },
          children: [
            new DocxTextRun({ text: "“", font: DISPLAY_FONT, size: 34, color: CYAN }),
            new DocxTextRun({ text, font: DISPLAY_FONT, size: 34, color: NAVY }),
            new DocxTextRun({ text: "”", font: DISPLAY_FONT, size: 34, color: CYAN }),
          ],
        }),
      ];
    }
    case "bullets":
      return block.items.map(
        (item) =>
          new Paragraph({
            bullet: { level: 0 },
            children: italicizeTerms(item, ctx.terms).flatMap((run) => toDocxRuns(run)),
          }),
      );
    case "figure": {
      const figure = ctx.figures.get(block.figure.id);
      const match = /^(Figure \d+:)\s*(.*)$/s.exec(block.figure.caption);
      const caption = new Paragraph({
        alignment: AlignmentType.LEFT,
        children: match
          ? [new DocxTextRun({ text: `${match[1]} `, bold: true, italics: true }), new DocxTextRun({ text: match[2]!, italics: true })]
          : [new DocxTextRun({ text: block.figure.caption, italics: true })],
      });

      return figure ? [imageParagraph(figure, AlignmentType.CENTER), caption] : [caption];
    }
    case "table":
      return [
        ...(block.table.caption
          ? [
              new Paragraph({
                alignment: AlignmentType.LEFT,
                keepNext: true,
                children: italicizeTerms([{ text: block.table.caption, bold: true }], ctx.terms).flatMap((run) => toDocxRuns(run)),
              }),
            ]
          : []),
        renderTable(block, ctx),
        new Paragraph({ spacing: { after: 80 }, children: [] }),
      ];
  }
}

function imageParagraph(figure: PreparedFigure, alignment: (typeof AlignmentType)[keyof typeof AlignmentType] = AlignmentType.CENTER): Paragraph {
  return new Paragraph({
    alignment,
    children: [
      new ImageRun({
        data: Buffer.from(figure.bytes),
        // docx sizes images in pixels at 96 dpi (= points × 4/3).
        transformation: { width: Math.round((figure.width * 4) / 3), height: Math.round((figure.height * 4) / 3) },
      }),
    ],
  });
}

/** Two borderless cells with a thin rule between them (logo | text, or text | icon). */
function sideBySide(first: Paragraph, second: Paragraph, narrow: "left" | "right"): Table {
  const rule = { style: BorderStyle.SINGLE, size: 4, color: RULE };
  const narrowWidth = narrow === "left" ? 2600 : 1100;

  return new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    borders: { ...NO_BORDERS, insideHorizontal: NO_BORDER, insideVertical: NO_BORDER },
    rows: [
      new TableRow({
        children: [
          new TableCell({
            width: narrow === "left" ? { size: narrowWidth, type: WidthType.DXA } : undefined,
            verticalAlign: VerticalAlign.CENTER,
            borders: { ...NO_BORDERS, right: narrow === "left" ? rule : NO_BORDER },
            margins: { right: 200 },
            children: [first],
          }),
          new TableCell({
            width: narrow === "right" ? { size: narrowWidth, type: WidthType.DXA } : undefined,
            verticalAlign: VerticalAlign.CENTER,
            borders: { ...NO_BORDERS, left: narrow === "right" ? rule : NO_BORDER },
            margins: { left: 200 },
            children: [second],
          }),
        ],
      }),
    ],
  });
}

let iconCache: Buffer | null = null;

/** The reference's "approved" mark: a cyan disc with a white check. */
function approvedIcon(): Paragraph {
  if (!iconCache) {
    const svg =
      '<svg xmlns="http://www.w3.org/2000/svg" width="96" height="96"><circle cx="48" cy="48" r="46" fill="#00B9F2"/>' +
      '<polyline points="26,50 42,66 72,32" fill="none" stroke="#fff" stroke-width="10" stroke-linecap="round" stroke-linejoin="round"/></svg>';
    iconCache = Buffer.from(new Resvg(svg, { fitTo: { mode: "width", value: 96 } }).render().asPng());
  }

  return new Paragraph({
    alignment: AlignmentType.CENTER,
    children: [new ImageRun({ data: iconCache, transformation: { width: 40, height: 40 } })],
  });
}

function renderTable(block: Extract<DraftBlock, { kind: "table" }>, ctx: Context): Table {
  const cellMargins = { top: 60, bottom: 60, left: 80, right: 80 };
  const rows: TableRow[] = [
    new TableRow({
      tableHeader: true,
      children: block.table.headers.map(
        (header) =>
          new TableCell({
            shading: { type: ShadingType.CLEAR, color: "auto", fill: HEADER_NAVY },
            borders: NO_BORDERS,
            margins: cellMargins,
            children: [
              new Paragraph({
                alignment: AlignmentType.CENTER,
                spacing: { after: 0 },
                children: [new DocxTextRun({ text: header, bold: true, color: "FFFFFF", size: 20 })],
              }),
            ],
          }),
      ),
    }),
  ];

  block.table.rows.forEach((row, index) => {
    rows.push(
      new TableRow({
        cantSplit: true,
        children: row.map(
          (cell) =>
            new TableCell({
              shading: index % 2 === 1 ? { type: ShadingType.CLEAR, color: "auto", fill: ZEBRA } : undefined,
              borders: NO_BORDERS,
              margins: cellMargins,
              children: [
                new Paragraph({
                  alignment: AlignmentType.LEFT,
                  spacing: { after: 0 },
                  children: italicizeTerms(cell, ctx.terms).flatMap((run) => toDocxRuns(run, 20)),
                }),
              ],
            }),
        ),
      }),
    );
  });

  const rule = { style: BorderStyle.SINGLE, size: 4, color: RULE };

  return new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    borders: { ...NO_BORDERS, bottom: rule, insideHorizontal: NO_BORDER, insideVertical: NO_BORDER },
    rows,
  });
}

/** One docx run per line; "\n" becomes a line break. References are colored. */
function toDocxRuns(run: TextRun, size?: number): DocxTextRun[] {
  const color = run.exhibitRef && run.exhibitRef.length > 0 ? LINK : run.refKind ? TABLE_REF : undefined;

  return run.text.split("\n").map(
    (line, index) =>
      new DocxTextRun({
        text: line,
        bold: run.bold,
        italics: run.italic,
        color,
        size,
        break: index > 0 ? 1 : undefined,
      }),
  );
}
