import { describe, expect, it } from "vitest";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import { assemblePetition } from "@/lib/documents/assemble";
import { renderPdf } from "@/lib/documents/pdf";
import { renderDocx } from "@/lib/documents/docx";
import type { SectionDraft } from "@/lib/types";
import { evidence } from "../helpers/factories";

const inputs = {
  records: {
    full_name: "Dr. Jane Q. Doe",
    address_line1: "100 Example Street",
    address_line2: "Ann Arbor, MI 48109",
    field_of_expertise: "cell biology",
    employer: "Example University",
    job_title: "Scientist",
    employment_letter: "ev-1",
    degree: "Ph.D.",
    degree_field: "Biology",
    degree_university: "Example University",
    degree_country: "Canada",
    degree_certificate: "ev-1",
    cv: "ev-1",
    letter_date: "2024-09-16",
    uscis_address: "USCIS\nTempe, AZ",
  },
};

const drafts: SectionDraft[] = [
  {
    criterionKey: "judging",
    status: "ready",
    generatorVersion: "t",
    warnings: [],
    blocks: [
      { kind: "heading", level: 3, text: "Reviews of α4β7 papers" },
      {
        kind: "table",
        table: { id: "reviews", caption: "Reviews", headers: ["No", "Journal"], rows: [[[{ text: "1" }], [{ text: "PeerJ" }]]] },
      },
      { kind: "paragraph", runs: [{ text: "Quoted:\nline two ≥ 1 [" }, { text: "", tableRef: "reviews" }, { text: "]" }] },
      { kind: "bullets", items: [[{ text: "Bullet one" }]] },
    ],
  },
];

async function pdfText(bytes: Buffer): Promise<{ pages: number; text: string }> {
  const doc = await getDocument({ data: new Uint8Array(bytes), verbosity: 0 }).promise;
  let text = "";

  for (let page = 1; page <= doc.numPages; page += 1) {
    const content = await (await doc.getPage(page)).getTextContent();
    text +=
      `\n=== ${page}\n` +
      content.items
        .map((item) => ("str" in item ? item.str + (item.hasEOL ? "\n" : "") : ""))
        .join("")
        .replace(/[ \t]+/g, " ");
  }

  return { pages: doc.numPages, text };
}

describe("export renderers", () => {
  const petition = assemblePetition({
    title: "Petition",
    applicant: { fullName: "Dr. Jane Q. Doe", field: "cell biology", employer: null, jobTitle: null },
    drafts,
    evidence: [evidence({ id: "ev-1", orderIndex: 0, title: "Employment letter" })],
    inputs,
  });

  it("renders the PDF with cover, TOC page numbers, sections, footer and safe characters", async () => {
    const { pages, text } = await pdfText(await renderPdf(petition));

    expect(pages).toBeGreaterThanOrEqual(3);
    expect(text).toContain("Dear Officer,");
    expect(text).toContain("Table of Contents");
    // TOC line for section II with the page it starts on (page 3: cover, TOC, sections).
    expect(text).toMatch(/\(I\) Evidence of my participation[\s\S]*?3/);
    expect(text).toContain("(I.A) Reviews of alpha4beta7 papers");
    expect(text).toContain("Table 1: Reviews");
    expect(text).toContain(">= 1 [Table 1]");
    expect(text).toContain("Dr. Jane Q. Doe’s Immigration Petition (EB-1A)");
  });

  it("renders the DOCX", async () => {
    const buffer = await renderDocx(petition);

    expect(buffer.subarray(0, 2).toString()).toBe("PK");
    expect(buffer.length).toBeGreaterThan(5000);
  });
});
