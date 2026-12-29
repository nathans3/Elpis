import { describe, expect, it } from "vitest";
import type { DraftBlock, EvidenceRow, RenderFigure } from "@/lib/types";
import type { DraftInput } from "@/lib/drafting/context";
import { groupRowsByTable } from "@/lib/drafting/context";
import { draftSection } from "@/lib/drafting/engine";
import { assemblePetition, canExport, resolveForPreview } from "@/lib/documents/assemble";
import { niceScale, renderChartSvg } from "@/lib/figures/charts";
import { chartToPng } from "@/lib/figures/raster";
import { figurePathOk, fitImage, imageInfo, validateFigureImage } from "@/lib/figures/image";
import { validateRow } from "@/lib/validation/schemas";
import { resolveApplicantRecord, toApplicantProfile } from "@/lib/records/profile";
import { evidence, row } from "../helpers/factories";
import { buildExhibitMap } from "@/lib/exhibits/engine";

const PETITION = "00000000-0000-4000-8000-0000000000aa";
const HASH = "a".repeat(64);
const IMAGE_PATH = `${PETITION}/figures/${HASH}.png`;

const EVIDENCE = ["ev-pub1", "ev-pub2", "ev-pub3", "ev-rev1", "ev-rev2", "ev-countries", "ev-list"].map((id, index) =>
  evidence({ id, title: id, orderIndex: index }),
);

/** Wording tests use upload-order exhibit numbers; citation order is tested in exhibit-numbering. */
const UPLOAD_ORDER = buildExhibitMap(EVIDENCE);

const PROFILE = toApplicantProfile(
  resolveApplicantRecord({ records: { full_name: "Test Persona", field_of_expertise: "cell biology", employer: "Northfield University" } }),
);

function pub(id: string, index: number, year: string, journal: string, ev: string): EvidenceRow {
  return row({ id, criterionKey: "authorship", tableKey: "publications", rowIndex: index, values: { year, journal, title: `Paper ${id}`, pmid: String(index + 1) }, evidenceItemIds: [ev] });
}

function figureRow(id: string, placement: string, caption: string, index = 0): EvidenceRow {
  return row({ id, criterionKey: "records", tableKey: "figures", rowIndex: index, values: { placement, caption, image: IMAGE_PATH } });
}

const BASE: EvidenceRow[] = [
  pub("p1", 0, "2015", "Cell Reports", "ev-pub1"),
  pub("p2", 1, "2018", "eLife", "ev-pub2"),
  pub("p3", 2, "2018", "eLife", "ev-pub3"),
  row({ criterionKey: "judging", tableKey: "manuscript_reviews", rowIndex: 0, values: { year: "2019", journal: "Cells", title: "M1" }, evidenceItemIds: ["ev-rev1"] }),
  row({ criterionKey: "judging", tableKey: "manuscript_reviews", rowIndex: 1, values: { year: "2021", journal: "Cells", title: "M2" }, evidenceItemIds: ["ev-rev2"] }),
];

function input(criterionKey: string, rows: EvidenceRow[], inputs: Record<string, string> = {}): DraftInput {
  return { criterionKey, profile: PROFILE, inputs, rowsByTable: groupRowsByTable(rows), evidence: EVIDENCE };
}

function figures(blocks: DraftBlock[]): RenderFigure[] {
  return blocks.flatMap((block) => (block.kind === "figure" ? [block.figure] : []));
}

function text(blocks: DraftBlock[]): string {
  return blocks
    .map((block) =>
      block.kind === "paragraph" || block.kind === "pullquote"
        ? block.runs.map((r) => r.text).join("")
        : block.kind === "figure"
          ? `<${block.figure.caption}>`
          : block.kind === "heading"
            ? block.text
            : "",
    )
    .join("\n");
}

describe("chart drawing", () => {
  it("chooses readable axis scales", () => {
    expect(niceScale(58)).toEqual({ max: 60, step: 20 });
    expect(niceScale(1.7)).toEqual({ max: 2, step: 0.5 });
    expect(niceScale(0)).toEqual({ max: 1, step: 0.2 });
  });

  it("draws every chart type and escapes record text", () => {
    const nobel = renderChartSvg({
      type: "nobel",
      bars: [
        { label: "A <b>&</b> B", citations: 40, rcr: 1.2, mine: false },
        { label: "Test Persona", citations: 58, rcr: 1.7, mine: true },
      ],
    });
    expect(nobel.svg).toContain("A &lt;b&gt;&amp;&lt;/b&gt; B");
    expect(nobel.svg).not.toContain("<b>");
    expect(nobel.svg).toContain("Total no. of citations");

    const timeline = renderChartSvg({ type: "timeline", series: [{ label: "Publications", counts: { "2015": 1, "2018": 2 } }] });
    // One labelled block per active year, one arrow per paper (as in the reference).
    expect(timeline.svg).toContain(">2015</text>");
    expect(timeline.svg).toContain(">2018</text>");
    expect(timeline.svg).not.toContain(">2016</text>");
    expect(timeline.svg.match(/<polygon/g)).toHaveLength(3);

    const peers = renderChartSvg({
      type: "peers",
      people: [{ name: "Dr. A", affiliation: "Lakeside", papers: 40, citations: 3000, h: 20, mine: false }],
    });
    expect(peers.svg).toContain("h-index");
    expect(peers.svg).toContain("3,000");
  });

  it("rasterizes charts to PNG with the bundled font", () => {
    const png = chartToPng({ type: "timeline", series: [{ label: "Reviews", counts: { "2020": 3 } }] });
    const info = imageInfo(new Uint8Array(png.png));

    expect(info).toEqual({ mime: "image/png", width: png.width * 2, height: png.height * 2 });
  });
});

describe("figure images", () => {
  const png = new Uint8Array(chartToPng({ type: "timeline", series: [{ label: "x", counts: { "2020": 1 } }] }).png);
  // Minimal JPEG header: SOI, APP0 (length 16), SOF0 with 300 × 200 px.
  const jpeg = new Uint8Array([
    0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, ...new Array(14).fill(0),
    0xff, 0xc0, 0x00, 0x11, 0x08, 0x00, 0xc8, 0x01, 0x2c, 0x03, 0, 0, 0, 0, 0, 0,
  ]);

  it("reads type and size from the file header, not the declared type", () => {
    expect(imageInfo(jpeg)).toEqual({ mime: "image/jpeg", width: 300, height: 200 });
    expect(validateFigureImage(new TextEncoder().encode("%PDF-1.7 ..."), "image/png", 1e6)).toEqual({ ok: false, error: "bad_signature" });
    expect(validateFigureImage(png, "image/gif", 1e6)).toEqual({ ok: false, error: "wrong_type" });
    expect(validateFigureImage(png, "image/png", 10)).toEqual({ ok: false, error: "too_large" });
    expect(validateFigureImage(png, "image/png", 1e7).ok).toBe(true);
  });

  it("only accepts hashed image paths inside the petition's figures folder", () => {
    expect(figurePathOk(PETITION, IMAGE_PATH)).toBe(true);
    expect(figurePathOk(PETITION, `other-petition/figures/${HASH}.png`)).toBe(false);
    expect(figurePathOk(PETITION, `${PETITION}/figures/../x.png`)).toBe(false);
    expect(validateRow("records", "figures", { placement: "media_commentary", caption: "Map", image: "../../etc/passwd" }, []).ok).toBe(false);
    expect(validateRow("records", "figures", { placement: "media_commentary", caption: "Map", image: IMAGE_PATH }, []).ok).toBe(true);
  });

  it("fits images without enlarging them", () => {
    expect(fitImage(2000, 1000, 500, 400)).toEqual({ width: 500, height: 250 });
    expect(fitImage(200, 100, 500, 400)).toEqual({ width: 200, height: 100 });
  });
});

describe("generated figures in the letter", () => {
  it("V starts with the activity chart, cited from V.B and V.C", () => {
    const blocks = draftSection(input("sustained_acclaim", BASE)).blocks;
    const [timeline] = figures(blocks);

    expect(blocks[0]!.kind).toBe("figure");
    expect(timeline!.chart).toEqual({
      type: "timeline",
      series: [
        { label: "Original articles published in international scientific journals", counts: { "2015": 1, "2018": 2 } },
        { label: "Manuscripts reviewed for international journals", counts: { "2019": 1, "2021": 1 } },
      ],
    });

    const body = text(resolveForPreview(blocks, EVIDENCE, undefined, UPLOAD_ORDER));
    expect(body).toContain("<Figure 1: Sustained international acclaim>");
    expect(body).toContain("since 2015 [Figure 1].");
    expect(body).toContain("prestigious, international journals [Figure 1].");
  });

  it("charts only activity that spans two or more years", () => {
    const oneYear = BASE.filter((r) => r.tableKey !== "manuscript_reviews" && r.id !== "p1");

    expect(figures(draftSection(input("sustained_acclaim", oneYear)).blocks)).toEqual([]);
  });
});

describe("uploaded figures", () => {
  const media: EvidenceRow[] = [
    ...BASE,
    row({ criterionKey: "records", tableKey: "media_summaries", values: { pub_row_id: "p2", outlet_count: "12" }, evidenceItemIds: ["ev-list"] }),
  ];
  const citationInputs = { openalex_total: "512", openalex_evidence: "ev-countries", citing_institutes: "587", citing_countries: "47" };

  it("places a media screenshot after the media summary and a map in the citation history", () => {
    const rows = [
      ...media,
      figureRow("f1", "media_commentary", "My papers provoked widespread commentary in national or international media", 0),
      figureRow("f2", "citation_history", "The geographical distribution of the citations my work has received", 1),
    ];
    const blocks = resolveForPreview(draftSection(input("major_significance", rows, citationInputs)).blocks, EVIDENCE, undefined, UPLOAD_ORDER);
    const body = text(blocks);

    expect(body).toMatch(/media attention\.\n<Figure 1: My papers provoked widespread commentary/);
    expect(body).toContain("cited a total of 512 times [Exhibit 6].");
    expect(body).toContain("spread across 47 different countries and territories [Figure 2].");
    expect(body).toContain("<Figure 2: The geographical distribution of the citations my work has received>");
  });

  it("appends section-end figures only when the section has content", () => {
    const withSection = draftSection(input("authorship", [...BASE, figureRow("f3", "section:authorship", "Publication timeline")]));
    const empty = draftSection(input("judging", [figureRow("f4", "section:judging", "Reviewer certificate")]));

    expect(figures(withSection.blocks).map((f) => f.caption)).toEqual(["Publication timeline"]);
    expect(withSection.blocks.at(-1)!.kind).toBe("figure");
    expect(empty.blocks).toEqual([]);
    expect(empty.warnings.some((w) => /no content yet/.test(w.message))).toBe(true);
  });

  it("ignores rows without an image or caption", () => {
    const incomplete = row({ criterionKey: "records", tableKey: "figures", values: { placement: "section:authorship", caption: "No image" } });

    expect(figures(draftSection(input("authorship", [...BASE, incomplete])).blocks)).toEqual([]);
  });
});

describe("figure numbering and export", () => {
  const rows = [...BASE, figureRow("f3", "section:authorship", "Publication timeline")];
  const drafts = ["authorship", "judging", "sustained_acclaim"].map((key) => draftSection(input(key, rows)));
  const petition = assemblePetition({ title: "Petition", applicant: PROFILE, drafts, evidence: EVIDENCE });
  const all = petition.sections.flatMap((section) => section.blocks);

  it("numbers figures in document order across sections", () => {
    expect(figures(all).map((f) => f.caption)).toEqual([
      "Figure 1: Publication timeline",
      "Figure 2: Sustained international acclaim",
    ]);
    expect(text(all)).toMatch(/since 2015 \[Table \d+, Figure 2\]\./);
  });

  it("renders charts and screenshots into PDF and DOCX", async () => {
    const { renderPdf } = await import("@/lib/documents/pdf");
    const { renderDocx } = await import("@/lib/documents/docx");
    const { getDocument } = await import("pdfjs-dist/legacy/build/pdf.mjs");
    const screenshot = new Uint8Array(chartToPng({ type: "timeline", series: [{ label: "x", counts: { "2020": 1 } }] }).png);
    const withImages = {
      ...petition,
      figureImages: { [IMAGE_PATH]: { bytes: screenshot, ...imageInfo(screenshot)! } as never },
      missingFigureCount: 0,
    };
    const pdf = await renderPdf(withImages);
    const doc = await getDocument({ data: new Uint8Array(pdf) }).promise;
    let pdfText = "";
    let images = 0;

    for (let page = 1; page <= doc.numPages; page += 1) {
      const p = await doc.getPage(page);
      pdfText += (await p.getTextContent()).items.map((item) => ("str" in item ? item.str : "")).join(" ");
      const ops = await p.getOperatorList();
      images += ops.fnArray.filter((fn: number) => fn === 85 /* paintImageXObject */).length;
    }

    const flat = pdfText.replace(/\s+/g, " ");
    expect(flat).toContain("Figure 1: Publication timeline");
    expect(flat).toContain("Figure 2: Sustained international acclaim");
    expect(images).toBe(2);

    const docx = Buffer.from(await renderDocx(withImages));
    expect(docx.includes("word/media/")).toBe(true);
  }, 30000);

  it("blocks export when a screenshot could not be loaded", () => {
    expect(canExport({ ...petition, missingFigureCount: 1 })).toBe(false);
  });
});
