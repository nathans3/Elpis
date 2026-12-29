import { describe, expect, it } from "vitest";
import { PDFDocument, StandardFonts } from "pdf-lib";
import { extractPdfText } from "@/lib/quotes/verify";
import { matchQuote } from "@/lib/quotes/match";

async function pdfWith(lines: string[]): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const page = doc.addPage([612, 792]);
  lines.forEach((line, index) => page.drawText(line, { x: 50, y: 700 - index * 16, size: 11, font }));

  return doc.save();
}

describe("quote verification against PDF text", () => {
  it("finds a quote that spans lines, with omissions", async () => {
    const text = await extractPdfText(
      await pdfWith([
        "PLOS ONE welcomes original research submissions from the natural sciences,",
        "medical research, engineering, as well as the related social sciences.",
      ]),
    );

    expect(matchQuote("PLOS ONE welcomes original research submissions from the natural sciences …", text).ok).toBe(true);
    expect(matchQuote("PLOS ONE welcomes original … medical research, engineering", text).ok).toBe(true);
    expect(matchQuote("PLOS ONE welcomes novel research", text)).toMatchObject({ ok: false });
  });

  it("returns no text for a page without a text layer (scan)", async () => {
    const doc = await PDFDocument.create();
    doc.addPage([612, 792]);
    const text = await extractPdfText(await doc.save());

    expect(text.replace(/\s/g, "")).toBe("");
  });
});
