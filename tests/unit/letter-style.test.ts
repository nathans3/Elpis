import { describe, expect, it } from "vitest";
import { Resvg } from "@resvg/resvg-js";
import { getDocument, OPS } from "pdfjs-dist/legacy/build/pdf.mjs";
import type { DraftBlock, TextRun } from "@/lib/types";
import { italicizeTerms } from "@/lib/documents/assemble";
import { assembleLetter } from "@/lib/documents/letter";
import { imageInfo } from "@/lib/figures/image";
import { resolveApplicantRecord, toApplicantProfile } from "@/lib/records/profile";
import { FULL_PETITION, LOGOS } from "../fixtures/full-petition";

/** The letter's reference styling: italics, logos, the approved icon, fonts and colors. */

const letter = assembleLetter({
  title: "Petition",
  applicant: toApplicantProfile(resolveApplicantRecord(FULL_PETITION.inputs)),
  ...FULL_PETITION,
});
const blocks: DraftBlock[] = letter.sections.flatMap((section) => section.blocks);
const join = (runs: TextRun[]) => runs.map((run) => (run.italic ? `*${run.text}*` : run.text)).join("");

function placeholder(color: string): Uint8Array {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="300" height="160"><rect width="300" height="160" fill="${color}"/></svg>`;

  return new Resvg(svg).render().asPng();
}

describe("journal titles in italics", () => {
  it("italicizes journal names in running text, but not inside quotations or references", () => {
    const runs = italicizeTerms(
      [
        { text: "I published a paper in Cell Reports. “Cell Reports publishes high-quality research” " },
        { text: "Exhibit 4", exhibitRef: ["e4"] },
        { text: " and reviewed for Cells." },
      ],
      ["Cell Reports", "Cells"],
    );

    expect(join(runs)).toBe(
      "I published a paper in *Cell Reports*. “Cell Reports publishes high-quality research” Exhibit 4 and reviewed for *Cells*.",
    );
  });

  it("matches whole names only", () => {
    expect(join(italicizeTerms([{ text: "Cellsignal and Cells" }], ["Cells"]))).toBe("Cellsignal and *Cells*");
  });

  it("collects the journal names from the record", () => {
    expect(letter.italicTerms).toEqual(expect.arrayContaining(["Nature communications", "PeerJ", "Journal of Example Cell Biology"]));
  });
});

describe("logos and the approved icon", () => {
  const asides = blocks.flatMap((block) => (block.kind === "paragraph" && block.aside ? [block.aside.storagePath] : []));

  it("places each uploaded logo beside the matching paragraph", () => {
    expect(asides).toEqual(expect.arrayContaining([LOGOS.uscis, LOGOS.journal, LOGOS.outlet, LOGOS.employer]));
    // USCIS appears beside every quoted finding and the NIW quote.
    expect(asides.filter((p) => p === LOGOS.uscis).length).toBeGreaterThanOrEqual(5);
  });

  it("ends each Part 1 criterion with the bold claim and the approved icon", () => {
    const closings = blocks.filter((block) => block.kind === "paragraph" && block.icon === "approved");

    expect(closings).toHaveLength(3);
    expect(closings.map((block) => (block.kind === "paragraph" ? block.runs.filter((r) => r.bold).map((r) => r.text).join("") : ""))).toEqual([
      "I have met the first criterion",
      "I have met the second criterion",
      "I have met the third criterion",
    ]);
  });

  it("draws the logos, the icon and the reference fonts and colors in the PDF", async () => {
    const { renderPdf } = await import("@/lib/documents/pdf");
    const figureImages = Object.fromEntries(
      Object.values(LOGOS).map((path, i) => {
        const bytes = placeholder(["#123", "#456", "#789", "#abc", "#def"][i]!);

        return [path, { bytes, ...imageInfo(bytes)! }];
      }),
    );
    const pdf = await renderPdf({ ...letter, figureImages: figureImages as never });
    const doc = await getDocument({ data: new Uint8Array(pdf) }).promise;
    let images = 0;
    const fills = new Set<string>();
    const fonts = new Set<string>();

    for (let p = 1; p <= doc.numPages; p += 1) {
      const page = await doc.getPage(p);
      const ops = await page.getOperatorList();
      ops.fnArray.forEach((fn, i) => {
        if (fn === OPS.paintImageXObject) {
          images += 1;
        }

        if (fn === OPS.setFillRGBColor) {
          fills.add(String(ops.argsArray[i]));
        }
      });
      const content = await page.getTextContent();
      Object.values(content.styles).forEach((style) => fonts.add(style.fontFamily));
    }

    // 3 charts + 5 distinct logos (USCIS repeats on several pages).
    expect(images).toBeGreaterThanOrEqual(3 + 5 + 4);
    // Navy table headers, cyan Part headings, blue exhibit links, red table references.
    for (const rgb of ["0,31,95", "0,185,242", "0,0,255", "192,0,0", "14,54,146"]) {
      expect(fills.has(rgb)).toBe(true);
    }
    // No blue panels: the cover letter and conclusion are on white.
    expect(fills.has("198,220,241")).toBe(false);
    expect(doc.numPages).toBeGreaterThanOrEqual(30);
  }, 60000);
});
