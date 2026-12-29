import { describe, expect, it } from "vitest";
import { degrees, PDFDocument, StandardFonts } from "pdf-lib";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import type { SupabaseClient } from "@supabase/supabase-js";
import { buildExhibitMap } from "@/lib/exhibits/engine";
import {
  exhibitPageRanges,
  exhibitProblemMessage,
  loadExhibitFiles,
  renderExhibitBundle,
} from "@/lib/documents/exhibits";
import { assemblePetition, canExport, exhibitListBlock, formatPageRange } from "@/lib/documents/assemble";
import { draftSection } from "@/lib/drafting/engine";
import { groupRowsByTable } from "@/lib/drafting/context";
import { resolveApplicantRecord, toApplicantProfile } from "@/lib/records/profile";
import { evidence, row } from "../helpers/factories";

async function pdf(pages: number, opts: { rotate?: number; cropOffset?: boolean; label?: string } = {}): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);

  for (let i = 0; i < pages; i += 1) {
    const page = doc.addPage([400, 600]);
    page.drawText(`${opts.label ?? "doc"} p${i + 1}`, { x: 50, y: 500, size: 12, font });

    if (opts.rotate) {
      page.setRotation(degrees(opts.rotate));
    }

    if (opts.cropOffset) {
      page.setCropBox(50, 50, 300, 500);
    }
  }

  return doc.save();
}

/** A storage stub with the same shape as the Supabase/demo clients. */
function storage(files: Record<string, Uint8Array>): SupabaseClient {
  return {
    storage: {
      from: () => ({
        download: async (path: string) =>
          files[path]
            ? { data: new Blob([new Uint8Array(files[path]!)]), error: null }
            : { data: null, error: new Error("not_found") },
      }),
    },
  } as unknown as SupabaseClient;
}

async function pageTexts(bytes: Buffer): Promise<string[]> {
  const doc = await getDocument({ data: new Uint8Array(bytes) }).promise;
  const texts: string[] = [];

  for (let p = 1; p <= doc.numPages; p += 1) {
    const content = await (await doc.getPage(p)).getTextContent();
    texts.push(content.items.map((item) => ("str" in item ? item.str : "")).join(" ").replace(/\s+/g, " "));
  }

  return texts;
}

describe("exhibit bundle", () => {
  it("numbers pages across exhibits and stamps every page", async () => {
    const items = [
      evidence({ id: "e1", title: "Employment letter", orderIndex: 0, storagePath: "p/e1.pdf" }),
      evidence({ id: "e2", title: "Ph.D. certificate", orderIndex: 1, storagePath: "p/e2.pdf" }),
      evidence({ id: "e3", title: "Rotated scan", orderIndex: 2, storagePath: "p/e3.pdf" }),
      evidence({ id: "e4", title: "Cropped page", orderIndex: 3, storagePath: "p/e4.pdf" }),
    ];
    const db = storage({
      "p/e1.pdf": await pdf(1, { label: "letter" }),
      "p/e2.pdf": await pdf(3, { label: "degree" }),
      "p/e3.pdf": await pdf(1, { rotate: 90, label: "scan" }),
      "p/e4.pdf": await pdf(2, { cropOffset: true, label: "crop" }),
    });
    const files = await loadExhibitFiles(db, buildExhibitMap(items).ordered, items);
    const ranges = exhibitPageRanges(files);

    expect(files.every((file) => file.problem === null)).toBe(true);
    expect(ranges).toEqual({
      e1: { start: 1, end: 1 },
      e2: { start: 2, end: 4 },
      e3: { start: 5, end: 5 },
      e4: { start: 6, end: 7 },
    });
    expect([ranges.e1, ranges.e2].map(formatPageRange)).toEqual(["1", "2-4"]);

    const bundle = await renderExhibitBundle(files, "Petition");
    const texts = await pageTexts(bundle);

    expect(texts).toHaveLength(7);
    expect(texts[0]).toContain("Exhibit 1 · Page 1");
    expect(texts[3]).toContain("Exhibit 2 · Page 4");
    expect(texts[3]).toContain("degree p3");
    expect(texts[4]).toContain("Exhibit 3 · Page 5");
    expect(texts[6]).toContain("Exhibit 4 · Page 7");

    // The stamp sits inside the visible (crop) area of an offset page.
    const doc = await getDocument({ data: new Uint8Array(bundle) }).promise;
    const cropped = await doc.getPage(6);
    const stampItem = (await cropped.getTextContent()).items.find((item) => "str" in item && item.str.startsWith("Exhibit 4"));
    const [, , , , x, y] = (stampItem as { transform: number[] }).transform;
    expect(x).toBeGreaterThan(50);
    expect(x).toBeLessThan(350);
    expect(y).toBeGreaterThan(50);
    expect(y).toBeLessThan(120);

    // On the 90°-rotated page the stamp is at the bottom-right as displayed.
    const rotated = await doc.getPage(5);
    const viewport = rotated.getViewport({ scale: 1 });
    const rotatedStamp = (await rotated.getTextContent()).items.find((item) => "str" in item && item.str.startsWith("Exhibit 3")) as { transform: number[] };
    const [vx, vy] = viewport.convertToViewportPoint(rotatedStamp.transform[4]!, rotatedStamp.transform[5]!) as [number, number];
    // Viewport origin is top-left; the displayed page is 600 wide × 400 tall.
    expect(viewport.width).toBe(600);
    expect(vx).toBeGreaterThan(400);
    expect(vy).toBeGreaterThan(360);
  });

  it("reports exhibits without a readable PDF and bundles a placeholder page for each", async () => {
    const items = [
      evidence({ id: "e1", title: "Letter", orderIndex: 0, storagePath: "p/e1.pdf" }),
      evidence({ id: "e2", title: "Web source", orderIndex: 1, storagePath: null }),
      evidence({ id: "e3", title: "Broken file", orderIndex: 2, storagePath: "p/e3.pdf" }),
    ];
    const db = storage({ "p/e1.pdf": await pdf(2), "p/e3.pdf": new TextEncoder().encode("%PDF-1.7 not really") });
    const files = await loadExhibitFiles(db, buildExhibitMap(items).ordered, items);

    expect(files.map((file) => file.problem)).toEqual([null, "no_file", "unreadable"]);
    expect(exhibitPageRanges(files)).toEqual({ e1: { start: 1, end: 2 }, e2: { start: 3, end: 3 }, e3: { start: 4, end: 4 } });
    expect(exhibitProblemMessage(files[1]!)).toBe(
      "Exhibit 2 (“Web source”) has no PDF. Attach the document in the Evidence library so it can be included in the exhibit bundle.",
    );
    const bundle = await PDFDocument.load(await renderExhibitBundle(files, "Petition"));
    expect(bundle.getPageCount()).toBe(4);
  });
});

describe("exhibit list in the letter", () => {
  const items = [
    evidence({ id: "e1", title: "Employment letter", orderIndex: 0 }),
    evidence({ id: "e2", title: "CV", orderIndex: 1 }),
  ];
  const profile = toApplicantProfile(resolveApplicantRecord({ records: { full_name: "Test Persona", field_of_expertise: "cell biology" } }));
  const reviews = [
    row({ criterionKey: "judging", tableKey: "manuscript_reviews", rowIndex: 0, values: { year: "2021", journal: "Cells", title: "M1" }, evidenceItemIds: ["e1"] }),
    row({ criterionKey: "judging", tableKey: "manuscript_reviews", rowIndex: 1, values: { year: "2022", journal: "Cells", title: "M2" }, evidenceItemIds: ["e2"] }),
  ];
  const petition = assemblePetition({
    title: "Petition",
    applicant: profile,
    drafts: [draftSection({ criterionKey: "judging", profile, inputs: {}, rowsByTable: groupRowsByTable(reviews), evidence: items })],
    evidence: items,
  });

  it("prints S.No | Exhibits | Pg.no once page numbers are known", () => {
    const withPages = { ...petition, exhibitPages: { e1: { start: 1, end: 1 }, e2: { start: 2, end: 7 } } };
    const block = exhibitListBlock(withPages);

    expect(block.kind === "table" && block.table.headers).toEqual(["S.No", "Exhibits", "Pg.no"]);
    expect(block.kind === "table" && block.table.rows.map((r) => r.map((c) => c[0]!.text))).toEqual([
      ["1.", "Employment letter", "1"],
      ["2.", "CV", "2-7"],
    ]);
    expect(exhibitListBlock(petition).kind === "table" && (exhibitListBlock(petition) as { table: { headers: string[] } }).table.headers).toEqual(["S.No", "Exhibits"]);
  });

  it("puts the page column in the exported PDF and blocks export when an exhibit has no file", async () => {
    const { renderPdf } = await import("@/lib/documents/pdf");
    const withPages = { ...petition, exhibitPages: { e1: { start: 1, end: 1 }, e2: { start: 2, end: 7 } }, exhibitProblems: [] };
    const text = (await pageTexts(await renderPdf(withPages))).join(" ");

    expect(text).toContain("Pg.no");
    expect(text).toMatch(/2\. CV 2-7/);
    expect(canExport({ ...withPages, exhibitProblems: ["Exhibit 2 has no PDF."] })).toBe(false);
  });
});
