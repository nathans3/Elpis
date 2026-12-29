import "server-only";
import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from "pdf-lib";

/**
 * A dated printout of data Elpis retrieved from a public database (OpenAlex,
 * iCite…) when the database has no page that prints well. It states the
 * source, the exact query addresses and the retrieval date, then lists the
 * data, so the exhibit can be checked against the source at any time.
 */

export interface ReportSection {
  heading: string;
  lines: string[];
  /** Lines printed first, marked in yellow (e.g. "Cited by 52 articles"). */
  highlight?: string[];
  /** Start this section on a new page. */
  newPage?: boolean;
}

const SAFE = /[^\x20-\x7E -ÿ]/g;

export async function reportPdf(input: { title: string; source: string; queries: string[]; retrievedAt: string; sections: ReportSection[] }): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  const regular = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const width = 612 - 72 * 2;
  let page: PDFPage = pdf.addPage([612, 792]);
  let y = 792 - 72;

  const wrap = (text: string, font: PDFFont, size: number) => {
    const lines: string[] = [];
    let line = "";

    for (const word of text.replace(SAFE, "?").split(/\s+/)) {
      const next = line ? `${line} ${word}` : word;

      if (font.widthOfTextAtSize(next, size) > width && line) {
        lines.push(line);
        line = word;
      } else {
        line = next;
      }
    }

    if (line) lines.push(line);

    return lines;
  };

  const write = (text: string, font = regular, size = 9.5, color = rgb(0, 0, 0), marked = false) => {
    for (const line of wrap(text, font, size)) {
      if (y < 72) {
        page = pdf.addPage([612, 792]);
        y = 792 - 72;
      }

      if (marked) {
        page.drawRectangle({ x: 70, y: y - size * 0.3, width: font.widthOfTextAtSize(line, size) + 4, height: size * 1.3, color: rgb(1, 0.93, 0.3) });
      }

      page.drawText(line, { x: 72, y, size, font, color });
      y -= size * 1.45;
    }
  };

  write(input.title, bold, 13);
  y -= 2;
  write(`Source: ${input.source}. Retrieved ${input.retrievedAt.slice(0, 10)}.`, regular, 8.5, rgb(0.3, 0.3, 0.3));

  for (const query of input.queries) write(`Query: ${query}`, regular, 7.5, rgb(0.35, 0.35, 0.35));

  for (const section of input.sections) {
    if (section.newPage) {
      page = pdf.addPage([612, 792]);
      y = 792 - 72;
    } else {
      y -= 8;
    }

    write(section.heading, bold, 10.5);

    for (const line of section.highlight ?? []) write(line, bold, 10.5, rgb(0, 0, 0), true);

    for (const line of section.lines) write(line);
  }

  return pdf.save();
}
