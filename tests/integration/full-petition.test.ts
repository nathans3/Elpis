import { describe, expect, it } from "vitest";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import { assembleLetter } from "@/lib/documents/letter";
import { canExport } from "@/lib/documents/assemble";
import { resolveApplicantRecord, toApplicantProfile } from "@/lib/records/profile";
import { FULL_PETITION } from "../fixtures/full-petition";

/**
 * End to end at the reference letter's scale: a full sample record goes in,
 * the complete letter comes out with the reference's structure, every
 * citation resolved, exhibits numbered by first citation, and a PDF of
 * comparable length.
 */

const { rows, inputs, evidence } = FULL_PETITION;
const letter = assembleLetter({
  title: "Petition",
  applicant: toApplicantProfile(resolveApplicantRecord(inputs)),
  inputs,
  rows,
  evidence,
});

describe("full-size sample petition", () => {
  it("has the reference letter's complete outline", () => {
    const labels = letter.toc.map((entry) => entry.label).filter(Boolean);

    expect(labels).toEqual([
      "(I)", "(I.A)", "(I.B)",
      "(II)", "(II.A)", "(II.B)", "(II.C)",
      "(III)", "(III.A)", "(III.B)", "(III.C)",
      "(IV)", "(IV.A)", "(IV.A1)", "(IV.A2)", "(IV.A3)", "(IV.A4)",
      "(IV.B)", "(IV.B1)", "(IV.B2)", "(IV.B3)", "(IV.B4)", "(IV.B5)", "(IV.B6)",
      // Perspective article and F1000Prime were removed: FCR and Nobel are B9 and B10.
      "(IV.B7)", "(IV.B8)", "(IV.B9)", "(IV.B10)",
      // Fellowships (V.A) were removed: publications and reviews are V.A and V.B.
      "(V)", "(V.A)", "(V.B)",
      // Competitive funding (VI.B) was removed: peers are VI.F with F1-F4.
      "(VI)", "(VI.A)", "(VI.B)", "(VI.C)", "(VI.D)", "(VI.E)",
      "(VI.F)", "(VI.F1)", "(VI.F2)", "(VI.F3)", "(VI.F4)",
      "(VII)",
    ]);
    expect(letter.toc.filter((entry) => !entry.label).map((entry) => entry.title)).toEqual([
      "Part 1 Analysis", "Part 2 Analysis", "Conclusion", "Acknowledgements", "Appendix A", "Exhibits",
    ]);
  });

  it("is complete: nothing left to fill in, every citation resolved, no critical warnings", () => {
    expect(letter.needsInputCount).toBe(0);
    expect(letter.unresolvedCitationCount).toBe(0);
    expect(letter.warnings.filter((w) => w.level === "critical")).toEqual([]);
    expect(canExport(letter)).toBe(true);
  });

  it("numbers exhibits by first citation, cover letter first, and leaves out the unused upload", () => {
    expect(letter.exhibitIndex.slice(0, 3).map((e) => e.title)).toEqual(["Employment letter", "Ph.D. certificate", "Curriculum vitae"]);
    expect(letter.exhibitIndex.map((e) => e.number)).toEqual(letter.exhibitIndex.map((_, i) => i + 1));
    expect(letter.exhibitIndex.some((e) => e.title === "Unused draft document")).toBe(false);
    expect(letter.exhibitIndex).toHaveLength(evidence.length - 1);
  });

  it("draws the generated figures in reference order", () => {
    const captions = letter.sections
      .flatMap((section) => section.blocks)
      .flatMap((block) => (block.kind === "figure" ? [block.figure.caption] : []));

    const nobel = letter.sections.flatMap((section) => section.blocks).find((block) => block.kind === "figure" && block.figure.chart?.type === "nobel");
    // Chart labels use the plain name, without "Dr." or "Ph.D.".
    expect(nobel?.kind === "figure" && nobel.figure.chart?.type === "nobel" && nobel.figure.chart.bars.find((bar) => bar.mine)?.label).toBe("Avery Lindqvist");
    expect(captions).toEqual([
      "Figure 1: The geographical distribution of the citations my work has received",
      "Figure 2: Comparative citations of 10 Nobel laureates’ papers and my paper published in 2010",
      "Figure 3: Sustained international acclaim",
      "Figure 4: Comparison of impact of scientific contributions",
    ]);
  });

  it("renders a PDF of comparable length with intact multi-line quotations", async () => {
    const { renderPdf } = await import("@/lib/documents/pdf");
    const pdf = await renderPdf({
      ...letter,
      exhibitPages: Object.fromEntries(letter.exhibitIndex.map((e, i) => [e.evidenceItemId, { start: i * 2 + 1, end: i * 2 + 2 }])),
    });
    const doc = await getDocument({ data: new Uint8Array(pdf) }).promise;
    let text = "";
    const pages: string[] = [];

    for (let page = 1; page <= doc.numPages; page += 1) {
      const content = await (await doc.getPage(page)).getTextContent();
      pages.push(content.items.map((item) => ("str" in item ? item.str : "")).join(" ").replace(/\s+/g, " "));
      text += ` ${pages[pages.length - 1]}`;
    }

    // Long tables repeat their header row on each page they run onto.
    const reviewHeaderPages = pages.filter((page) => /No Year Journal Title of the manuscript Evidence/.test(page)).length;
    expect(reviewHeaderPages).toBeGreaterThanOrEqual(2);

    const flat = text.replace(/\s+/g, " ");

    // The reference is 44 pages with larger type; the letter must not be a stub.
    expect(doc.numPages).toBeGreaterThanOrEqual(30);
    expect(flat).toContain("2. Final Merits Determination");
    // Line breaks inside quotations must never print as "?".
    expect(flat).not.toMatch(/Determination ?\?/);
    expect(flat).not.toMatch(/\? ?…/);
    expect(flat).toContain("S.No Exhibits Pg.no");
  }, 30000);
});
