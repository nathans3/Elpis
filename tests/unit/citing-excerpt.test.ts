import { describe, expect, it } from "vitest";
import { PDFDocument, StandardFonts } from "pdf-lib";
import { citesNumber, excerptCitingPdf, planExcerpt, readPdfPages, type PdfPageText } from "@/lib/pdf/excerpt";
import { extractPdfText } from "@/lib/quotes/verify";

const TITLE = "Regulatory T cells restrain tissue inflammation in mice";
const QUOTE = "Building on the finding that regulatory T cells restrain tissue inflammation, we tested whether the same cells protect the gut.";

const line = (text: string, y: number) => ({ text, x: 50, y, width: 400, height: 10 });
const page = (...texts: string[]): PdfPageText => ({ text: texts.join("\n"), lines: texts.map((text, index) => line(text, 700 - index * 14)) });

async function article(pages: string[][]): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  const font = await pdf.embedFont(StandardFonts.Helvetica);

  for (const lines of pages) {
    const sheet = pdf.addPage([612, 792]);
    lines.forEach((text, index) => sheet.drawText(text, { x: 50, y: 740 - index * 16, size: 9, font }));
  }

  return pdf.save();
}

describe("citing-paper excerpts", () => {
  it("cites by number: lists, ranges and spaced brackets", () => {
    expect(citesNumber("resistance ( 14 , 17 , 23 ).", 17)).toBe(true);
    expect(citesNumber("isolates (19–22) and", 21)).toBe(true);
    expect(citesNumber("shown [12-15].", 16)).toBe(false);
    expect(citesNumber("in 2014 (Fig. 3)", 3)).toBe(false);
  });

  it("keeps the first page, the citing page and the reference page, highlighting only the entry", () => {
    const pages = [
      page("A study of the gut", "Authors and affiliations"),
      page("Introduction text without the citation"),
      page("Methods text"),
      page("Building on the finding that regulatory T cells restrain tissue", "inflammation, we tested whether the same cells protect the gut.", "Unrelated next sentence."),
      page("Results text"),
      page(
        "References",
        "13. A. Other et al., Regulatory T cells in the lung. Immunity 5, 1-2 (2019).",
        "14. J. Rivera et al., Regulatory T cells restrain tissue",
        "inflammation in mice. Cell Rep. 3, 4-5 (2021).",
        "15. B. Third et al., Tissue inflammation in humans. Nature 1, 1 (2020).",
      ),
    ];
    const plan = planExcerpt(pages, { quote: QUOTE, title: TITLE })!;

    expect(plan.pages).toEqual([0, 3, 5]);
    expect(plan.highlights.get(3)!.map((entry) => entry.text)).toHaveLength(2);
    expect(plan.highlights.get(5)!.map((entry) => entry.text)).toEqual([
      "14. J. Rivera et al., Regulatory T cells restrain tissue",
      "inflammation in mice. Cell Rep. 3, 4-5 (2021).",
    ]);
  });

  it("without a quoted passage, finds the page citing the entry number", () => {
    const pages = [page("Title"), page("Background (3, 7)."), page("These cells protect the gut (12–15)."), page("More"), page("More"), page("References", `14. J. Rivera et al., ${TITLE}. Cell Rep. (2021).`)];

    expect(planExcerpt(pages, { quote: "", title: TITLE })!.pages).toEqual([0, 2, 5]);
  });

  it("files the full article when the passage and the entry cannot be found", () => {
    const pages = [page("Title"), page("a"), page("b"), page("c"), page("d")];

    expect(planExcerpt(pages, { quote: QUOTE, title: TITLE })).toBeNull();
  });

  it("builds the excerpt PDF from the original pages, with the passage still readable", async () => {
    const bytes = await article([
      ["A study of the gut", "Authors"],
      ["Introduction"],
      ["Building on the finding that regulatory T cells restrain tissue", "inflammation, we tested whether the same cells protect the gut."],
      ["Discussion"],
      ["Methods"],
      ["References", "14. J. Rivera et al., Regulatory T cells restrain tissue", "inflammation in mice. Cell Rep. 3, 4-5 (2021)."],
    ]);
    const excerpt = (await excerptCitingPdf(bytes, { quote: QUOTE, title: TITLE }))!;

    expect(excerpt).toMatchObject({ pages: [1, 3, 6], of: 6 });
    expect(excerpt.highlighted).toBeGreaterThanOrEqual(4);
    expect(await readPdfPages(excerpt.bytes)).toHaveLength(3);
    expect(await extractPdfText(excerpt.bytes)).toContain("we tested whether the same cells protect the gut");
  });
});
