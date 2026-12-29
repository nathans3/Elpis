import { describe, expect, it } from "vitest";
import type { DraftBlock, EvidenceRow } from "@/lib/types";
import type { DraftInput } from "@/lib/drafting/context";
import { groupRowsByTable } from "@/lib/drafting/context";
import { draftSection, draftTask } from "@/lib/drafting/engine";
import { getTask } from "@/lib/agents/catalog";
import { assemblePetition, resolveForPreview } from "@/lib/documents/assemble";
import { institutionKey } from "@/lib/pipeline/affiliation";
import { normalizeJournalName } from "@/lib/research/journals";
import { resolveApplicantRecord, toApplicantProfile } from "@/lib/records/profile";
import { standardReferenceTag } from "@/lib/references/standard";
import { ordinalSuffix } from "@/lib/drafting/templates/part2";
import { evidence, row } from "../helpers/factories";
import { buildExhibitMap } from "@/lib/exhibits/engine";

/** Golden tests for V (sustained acclaim), VI (top of field) and VII (benefit). */

const IDS = [
  "ev-pub1", // 1
  "ev-pub2", // 2
  "ev-pub3", // 3
  "ev-rev1", // 4
  "ev-rev2", // 5
  "ev-rev3", // 6
  "ev-award1", // 7
  "ev-funder1", // 8
  "ev-crit1", // 9
  "ev-recip1", // 10
  "ev-award2", // 11
  "ev-ext2", // 12
  "ev-employment", // 13
  "ev-carnegie", // 14
  "ev-pm-fm", // 15 Policy Manual final merits
  "ev-acc1", // 16
  "ev-acc2", // 17
  "ev-sjr1", // 18
  "ev-sjr2", // 19
  "ev-gs1", // 20
  "ev-gs-help", // 21
  "ev-bornmann", // 22
  "ev-beam", // 23
  "ev-sjr-rev", // 24
  "ev-vavrycuk", // 25
  "ev-comparison", // 26
  "ev-peer-carnegie", // 27
  "ev-peer-qs", // 28
  "ev-hirsch", // 29
  "ev-benefit", // 30
  "ev-niw", // 31
  "ev-pm-niw", // 32
  "ev-mdpi-criteria", // 33
];

const TAGS: Record<string, string[]> = {
  "ev-pm-fm": [standardReferenceTag("uscis_pm_final_merits")],
  "ev-gs-help": [standardReferenceTag("google_scholar_metrics")],
  "ev-bornmann": [standardReferenceTag("bornmann_marx_2013")],
  "ev-vavrycuk": [standardReferenceTag("vavrycuk_2018")],
  "ev-hirsch": [standardReferenceTag("hirsch_2005")],
  "ev-pm-niw": [standardReferenceTag("uscis_pm_niw")],
};

const EVIDENCE = IDS.map((id, index) =>
  evidence({ id, title: id, orderIndex: index, criterionKeys: TAGS[id] ?? [] }),
);

/** Wording tests use upload-order exhibit numbers; citation order is tested in exhibit-numbering. */
const UPLOAD_ORDER = buildExhibitMap(EVIDENCE);

const EMPLOYER = "Northfield University";

function pub(id: string, index: number, values: Record<string, string>, ev: string): EvidenceRow {
  return row({ id, criterionKey: "authorship", tableKey: "publications", rowIndex: index, values, evidenceItemIds: [ev] });
}

function review(index: number, year: string, journal: string, ev: string): EvidenceRow {
  return row({ criterionKey: "judging", tableKey: "manuscript_reviews", rowIndex: index, values: { year, journal, title: `Manuscript ${index + 1}` }, evidenceItemIds: [ev] });
}

function journalProfile(journal: string, values: Record<string, string>): EvidenceRow {
  return row({ criterionKey: "records", tableKey: "journal_profiles", values: { journal, journal_key: normalizeJournalName(journal), ...values } });
}

function ranking(journal: string, rank: string, total: string, category: string, ev: string): EvidenceRow {
  return row({
    criterionKey: "authorship",
    tableKey: "journal_rankings",
    values: { journal, journal_key: normalizeJournalName(journal), rank, total, category, year: "2024" },
    evidenceItemIds: [ev],
  });
}

function institution(name: string, values: Record<string, string>): EvidenceRow {
  return row({ criterionKey: "records", tableKey: "institutions", values: { institution: name, institution_key: institutionKey(name), ...values } });
}

function peer(name: string, institutionName: string, country: string, papers: string, citations: string, h: string): EvidenceRow {
  return row({ criterionKey: "top_of_field", tableKey: "peers", values: { name, title: "Professor", institution: institutionName, country, papers, citations, h_index: h } });
}

const P1 = pub("p1", 0, { year: "2015", journal: "Cell Reports", title: "Alpha signalling", pmid: "1" }, "ev-pub1");
const P2 = pub("p2", 1, { year: "2018", journal: "eLife", title: "Beta trafficking", pmid: "2" }, "ev-pub2");
const P3 = pub("p3", 2, { year: "2018", journal: "eLife", title: "Gamma control", pmid: "3" }, "ev-pub3");

const BASE_ROWS: EvidenceRow[] = [
  P1,
  P2,
  P3,
  review(0, "2019", "Cells", "ev-rev1"),
  review(1, "2020", "Cells", "ev-rev2"),
  review(2, "2020", "International Journal of Molecular Sciences", "ev-rev3"),
  // Publisher reviewer criteria (V.C example).
  journalProfile("Cells", { publisher: "MDPI", gs_category: "Cell Biology", gs_rank: "5", gs_evidence: "ev-gs1" }),
  journalProfile("International Journal of Molecular Sciences", { publisher: "MDPI" }),
  row({ criterionKey: "records", tableKey: "publisher_profiles", values: { publisher: "MDPI" } }),
  row({
    criterionKey: "records",
    tableKey: "quotes",
    values: {
      subject_type: "publisher",
      subject_key: "mdpi",
      kind: "reviewer_criteria",
      quote: "Reviewers should have made a significant contribution to the field",
      verification: "verified",
      source_evidence: "ev-mdpi-criteria",
    },
  }),
  // VI.A employer.
  institution(EMPLOYER, { carnegie: "Very High Research Activity", carnegie_evidence: "ev-carnegie", country: "USA" }),
  // VI.C acceptance rates and VI.D Google Scholar ranks.
  journalProfile("eLife", { acceptance_rate: "15", acceptance_evidence: "ev-acc1", gs_category: "Cell Biology", gs_rank: "4", gs_evidence: "ev-gs1" }),
  journalProfile("Cell Reports", { acceptance_rate: "28", acceptance_from_rejection: "yes", acceptance_evidence: "ev-acc2" }),
  ranking("eLife", "12", "240", "Immunology", "ev-sjr1"),
  ranking("Cell Reports", "30", "300", "Cell Biology", "ev-sjr2"),
  ranking("Cells", "40", "400", "Cell Biology", "ev-sjr-rev"),
  // VI.E beamplot.
  row({ criterionKey: "authorship", tableKey: "publication_metrics", values: { pub_row_id: "p1", beamplot_percentile: "81" } }),
  row({ criterionKey: "authorship", tableKey: "publication_metrics", values: { pub_row_id: "p2", beamplot_percentile: "96" } }),
  // VI.G peers.
  peer("Dr. A", "Lakeside University", "USA", "40", "3000", "20"),
  peer("Dr. B", "Royal Institute", "UK", "60", "5000", "30"),
  institution("Lakeside University", { carnegie: "Very High Research Activity", carnegie_evidence: "ev-peer-carnegie", country: "USA" }),
  institution("Royal Institute", { world_ranking: "#25 in the QS World University Rankings 2025", ranking_evidence: "ev-peer-qs", country: "UK" }),
];

const INPUTS: Record<string, string> = {
  beamplot_evidence: "ev-beam",
  my_papers: "55",
  my_citations: "6000",
  my_h_index: "28",
  comparison_window: "2015 to 2025",
  comparison_evidence: "ev-comparison",
  benefit_statement: "Cell biology underpins new treatments for heart disease.",
  benefit_evidence: "ev-benefit",
  niw_approval: "ev-niw",
};

const PROFILE = toApplicantProfile(
  resolveApplicantRecord({
    records: {
      full_name: "Test Persona",
      field_of_expertise: "cell and molecular biology",
      employer: EMPLOYER,
      job_title: "Research Scientist",
      employment_letter: "ev-employment",
    },
  }),
);

function input(criterionKey: string, rows = BASE_ROWS, inputs: Record<string, string> = INPUTS): DraftInput {
  return { criterionKey, profile: PROFILE, inputs, rowsByTable: groupRowsByTable(rows), evidence: EVIDENCE };
}

function text(blocks: DraftBlock[]): string {
  return blocks
    .map((block) =>
      block.kind === "heading"
        ? block.text
        : block.kind === "table"
          ? [`[${block.table.caption}]`, ...block.table.rows.map((r) => r.map((c) => c.map((x) => x.text).join("")).join(" | "))].join("\n")
          : block.kind === "bullets"
            ? block.items.map((item) => item.map((r) => r.text).join("")).join("\n")
            : block.kind === "figure"
              ? `[${block.figure.caption}]`
              : block.runs.map((r) => r.text).join(""),
    )
    .join("\n");
}

const preview = (blocks: DraftBlock[]) => text(resolveForPreview(blocks, EVIDENCE, undefined, UPLOAD_ORDER));

describe("V sustained acclaim", () => {
  const draft = draftSection(input("sustained_acclaim"));
  const body = preview(draft.blocks);

  it("has no critical grounding warnings or blocking gaps", () => {
    expect(draft.warnings.filter((w) => w.level === "critical")).toEqual([]);
    expect(draft.warnings.filter((w) => w.code === "needs_input")).toEqual([]);
  });

  it("summarizes publications and reviews year by year", () => {
    expect(body).toMatch(/I have been regularly publishing my research findings in peer-reviewed, international journals since 2015 \[Figure 1\]\. I published 1 paper in the year 2015/);
    expect(body).toContain("2 papers in the year 2018");
    expect(body).toContain("I have been repeatedly invited – three times so far – to review manuscripts submitted to MDPI journals");
    expect(body).toContain("“Reviewers should have made a significant contribution to the field” [Exhibit 33]");
  });
});

describe("VI top of the field", () => {
  const draft = draftSection(input("top_of_field"));
  const body = preview(draft.blocks);

  it("has no critical grounding warnings or blocking gaps", () => {
    expect(draft.warnings.filter((w) => w.level === "critical")).toEqual([]);
    expect(draft.warnings.filter((w) => w.code === "needs_input")).toEqual([]);
  });

  it("argues the employer's Carnegie Classification", () => {
    expect(body).toContain(
      "I am currently employed as Research Scientist at Northfield University [Exhibit 13], which is recognized as having very high research activity by the Carnegie Classification of Institutions of Higher Education [Exhibit 14].",
    );
    expect(body).toMatch(/USCIS Policy Manual reads: “.+” \[Exhibit 15\]\./s);
  });

  it("states the acceptance-rate range with the rejection-rate footnote", () => {
    expect(body).toContain("The acceptance rates of the journals where my research has been published range from 15% to 28% [Table");
    expect(body).toContain("Cell Reports | 28%* | Exhibit 17");
    expect(body).toContain("*Acceptance rate calculated from the journal’s rejection rate.");
  });

  it("ranks published journals by Scimago and Google Scholar", () => {
    expect(body).toContain("these top-ranking journals belong to the top 5.00% to top 10.00% of journals in their Scimago subject categories");
    expect(body).toContain("In terms of ranking, this journal is ranked #4 in its Google Scholar category.");
    expect(body).toContain("Regardless of the portals used as a source of journal ranking");
  });

  it("reports the citation percentile range", () => {
    expect(body).toContain("Citation percentiles reveal my publications belong to the top 19% of the articles with most citations");
    expect(body).toContain("with citation percentiles ranging from the 81st to the 96th percentile (Source: OpenAlex) [Exhibit 23].");
  });

  it("ranks reviewed journals separately", () => {
    expect(body).toContain("I have been invited to review manuscripts submitted to top-ranking journals, which, in terms of percentage, belong to the top 10.00% of journals");
    expect(body).toContain("being invited to review manuscripts in such top-ranking journals signifies that I belong to the exclusive group");
  });

  it("states peer comparisons only as far as the numbers support", () => {
    expect(body).toContain("My h-index is comparable to faculty members from premier institutes around the world");
    // 55 papers: above the average (50) but not above Dr. B (60).
    expect(body).toContain("Within the period 2015 to 2025, I have published more papers (55) than the average of the well-established researchers in my field (50.0)");
    // 6000 citations: above every peer.
    expect(body).toContain("I have received more citations (6000) than any of the well-established researchers in my field");
    expect(body).toContain("my h-index is 28, which is higher than the average h-index of 25.0");
    expect(body).toContain("Lakeside University | Very High Research Activity | Exhibit 27");
    expect(body).toContain("it follows that the American researcher listed in Table 8 is among the small percentage");
    expect(body).toContain("both researchers whose profiles are compared with mine in Table 7 are among");
    expect(body).toContain("I compared the profiles of 2 prominent scientists who run their labs in elite research institutes in the United States and abroad [Exhibit 26].");
    expect(body).toContain("Royal Institute | #25 in the QS World University Rankings 2025 | Exhibit 28");
  });

  it("draws the peer comparison chart (Figure 5) with my row highlighted", () => {
    const chart = draft.blocks.flatMap((b) => (b.kind === "figure" ? [b.figure] : [])).find((f) => f.id === "peer_chart");

    expect(body).toContain("Figure 1: Comparison of impact of scientific contributions");
    expect(chart?.chart).toEqual({
      type: "peers",
      people: [
        { name: "Dr. B", affiliation: "Royal Institute", papers: 60, citations: 5000, h: 30, mine: false },
        { name: "Test Persona", affiliation: "Northfield University", papers: 55, citations: 6000, h: 28, mine: true },
        { name: "Dr. A", affiliation: "Lakeside University", papers: 40, citations: 3000, h: 20, mine: false },
      ],
    });
  });

  it("drops comparisons the numbers do not support", () => {
    const result = preview(draftSection(input("top_of_field", BASE_ROWS, { ...INPUTS, my_papers: "10", my_h_index: "5" })).blocks);

    expect(result).not.toContain("published more papers");
    expect(result).not.toContain("higher than the average h-index");
    expect(result).toContain("My research profile compared with faculty members from premier institutes around the world");
  });

  it("does not claim the group is at the top until institutions are documented", () => {
    const rows = BASE_ROWS.filter((r) => r.tableKey !== "institutions" || r.values.institution === EMPLOYER);
    const result = draftSection(input("top_of_field", rows));
    const out = preview(result.blocks);

    expect(out).not.toContain("are among the small percentage at the top of their field");
    expect(out).not.toContain("Scientists selected for profile comparison");
    expect(result.warnings.some((w) => /the institutions of 2 comparison researchers/.test(w.message))).toBe(true);
  });

  it("asks for the petitioner's numbers before comparing", () => {
    const result = draftSection(input("top_of_field", BASE_ROWS, { ...INPUTS, my_h_index: "" }));

    expect(text(result.blocks)).not.toContain("Comparative analysis");
    expect(result.warnings.some((w) => /not computed yet/.test(w.message))).toBe(true);
  });

  it("runs each checklist task on its own subsection", () => {
    const task = getTask("top_of_field", "beamplot")!;
    const result = preview(draftTask(task, input("top_of_field")).blocks);

    expect(result).toContain("Citation percentiles reveal");
    expect(result).not.toContain("Carnegie");
  });
});

describe("VII prospective benefit", () => {
  it("adds the NIW approval with the Dhanasar conclusion", () => {
    const draft = draftSection(input("prospective_benefit"));
    const body = preview(draft.blocks);

    expect(draft.warnings.filter((w) => w.level === "critical")).toEqual([]);
    expect(body).toContain(
      "As discussed above, I seek to continue my work in the field of cell and molecular biology. Cell biology underpins new treatments for heart disease [Exhibit 30]. My proven expertise",
    );
    expect(body).toContain("USCIS has already approved my National Interest Waiver (NIW) petition [Exhibit 31].");
    expect(body).toContain("it confirms that I have met all three prongs of the Dhanasar standard");
  });

  it("omits the NIW paragraphs without an approval", () => {
    const body = preview(draftSection(input("prospective_benefit", BASE_ROWS, { ...INPUTS, niw_approval: "" })).blocks);

    expect(body).not.toContain("National Interest Waiver");
  });
});

describe("Part 2 assembly", () => {
  it("numbers Part 2 tables after Part 1 and renders optional table refs", () => {
    const drafts = ["authorship", "judging", "sustained_acclaim", "top_of_field"].map((key) => draftSection(input(key)));
    const petition = assemblePetition({ title: "Petition", applicant: PROFILE, drafts, evidence: EVIDENCE });
    const all = petition.sections.map((section) => text(section.blocks)).join("\n");

    expect(all).toMatch(/international journals since 2015 \[Table \d+, Figure \d+\]\./);
    expect(all).not.toContain("[needs input]");
  });

  it("numbers the peer-comparison subsections like the reference (VI.F1, F2, … now that funding is gone)", () => {
    const petition = assemblePetition({ title: "Petition", applicant: PROFILE, drafts: [draftSection(input("top_of_field"))], evidence: EVIDENCE });
    const labels = petition.toc.filter((entry) => /F\d\)$/.test(entry.label)).map((entry) => `${entry.label} ${entry.title}`);

    expect(labels).toEqual([
      "(I.F1) Scientists selected for profile comparison are among the small percentage at the top of the field",
      "(I.F2) Number of published papers",
      "(I.F3) Number of Citations",
      "(I.F4) h-Index",
    ]);
  });

  it("formats ordinals", () => {
    expect([1, 2, 3, 4, 11, 12, 13, 21, 72, 91].map(ordinalSuffix)).toEqual([
      "1st", "2nd", "3rd", "4th", "11th", "12th", "13th", "21st", "72nd", "91st",
    ]);
  });
});

describe("Part 2 export", () => {
  it("renders Part 2 sections to PDF and DOCX", async () => {
    const { renderPdf } = await import("@/lib/documents/pdf");
    const { renderDocx } = await import("@/lib/documents/docx");
    const { getDocument } = await import("pdfjs-dist/legacy/build/pdf.mjs");
    const drafts = ["sustained_acclaim", "top_of_field", "prospective_benefit"].map((key) => draftSection(input(key)));
    const petition = assemblePetition({ title: "Petition", applicant: PROFILE, drafts, evidence: EVIDENCE });
    const pdf = await renderPdf(petition);
    const docx = await renderDocx(petition);
    const doc = await getDocument({ data: new Uint8Array(pdf) }).promise;
    let all = "";

    for (let page = 1; page <= doc.numPages; page += 1) {
      const content = await (await doc.getPage(page)).getTextContent();
      all += content.items.map((item) => ("str" in item ? item.str : "")).join(" ");
    }

    expect(docx.byteLength).toBeGreaterThan(5000);
    expect(all.replace(/\s+/g, " ")).toContain("I have been regularly publishing my research findings");
    expect(all).toContain("Dhanasar");
  }, 30000);
});

describe("averages printed next to a claim", () => {
  it("keeps enough decimals that the printed average stays below mine", async () => {
    const { averageBelow } = await import("@/lib/drafting/templates/part1");

    expect(averageBelow(50, 55)).toBe("50.0");
    expect(averageBelow(54.96, 55)).toBe("54.96");
    expect(averageBelow(0.885, 1.67, 2)).toBe("0.89");
  });
});
