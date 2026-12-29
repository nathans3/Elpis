import { describe, expect, it } from "vitest";
import type { DraftBlock, EvidenceRow } from "@/lib/types";
import type { DraftInput } from "@/lib/drafting/context";
import { groupRowsByTable } from "@/lib/drafting/context";
import { draftSection } from "@/lib/drafting/engine";
import { appendixBlocks } from "@/lib/drafting/templates/significance";
import { resolveForPreview } from "@/lib/documents/assemble";
import { resolveApplicantRecord, toApplicantProfile } from "@/lib/records/profile";
import { standardReferenceTag } from "@/lib/references/standard";
import { evidence, row } from "../helpers/factories";
import { buildExhibitMap } from "@/lib/exhibits/engine";

/** Golden tests for IV.B (B1-B12): reference wording with fixture facts. */

const IDS = [
  "ev-pub1", // 1
  "ev-pub2", // 2
  "ev-pub3", // 3
  "ev-list", // 4
  "ev-news1", // 5
  "ev-news2", // 6
  "ev-about-outlet", // 7
  "ev-gs", // 8
  "ev-wos", // 9
  "ev-inst", // 10
  "ev-cite1", // 11
  "ev-pm", // 12 (Policy Manual criterion 5)
  "ev-about-ns", // 13
  "ev-search", // 14
  "ev-review-paper", // 15
  "ev-hutchins", // 16
  "ev-icite", // 17
  "ev-s2faq", // 18
  "ev-s2list", // 19
  "ev-persp", // 20
  "ev-f1000", // 21
  "ev-fcr1", // 22
  "ev-nobel-cites", // 23
  "ev-nobel-rcr", // 24
];

const TAGS: Record<string, string[]> = {
  "ev-pm": [standardReferenceTag("uscis_pm_criterion5")],
  "ev-hutchins": [standardReferenceTag("rcr_method")],
  "ev-s2faq": [standardReferenceTag("semantic_scholar_influential")],
};

const EVIDENCE = IDS.map((id, index) =>
  evidence({ id, title: id, orderIndex: index, criterionKeys: TAGS[id] ?? [] }),
);

/** Wording tests use upload-order exhibit numbers; citation order is tested in exhibit-numbering. */
const UPLOAD_ORDER = buildExhibitMap(EVIDENCE);

function pub(id: string, index: number, values: Record<string, string>, ev: string): EvidenceRow {
  return row({ id, criterionKey: "authorship", tableKey: "publications", rowIndex: index, values, evidenceItemIds: [ev] });
}

const P1 = pub("p1", 0, { year: "2010", journal: "Antimicrobial agents and chemotherapy", title: "A transporter family in yeast", pmid: "19000101" }, "ev-pub1");
const P2 = pub("p2", 1, { year: "2016", journal: "eLIFE", title: "Lysosomal signaling controls stem cell quiescence", pmid: "19000102" }, "ev-pub2");
const P3 = pub("p3", 2, { year: "2021", journal: "Nature communications", title: "Live-cell reporters of chromosome repair", pmid: "19000103" }, "ev-pub3");

function metric(pubId: string, values: Record<string, string>): EvidenceRow {
  return row({ criterionKey: "authorship", tableKey: "publication_metrics", values: { pub_row_id: pubId, ...values } });
}

const ROWS: EvidenceRow[] = [
  P1,
  P2,
  P3,
  // The petitioner is first author of the eLIFE paper.
  row({ criterionKey: "authorship", tableKey: "publication_authors", values: { pub_row_id: "p2", position: "1", is_client: "yes", author: "Me" } }),
  // B1
  row({ criterionKey: "records", tableKey: "media_summaries", values: { pub_row_id: "p3", outlet_count: "12" }, evidenceItemIds: ["ev-list"] }),
  row({
    criterionKey: "records",
    tableKey: "media_coverage",
    rowIndex: 0,
    values: {
      pub_row_id: "p3",
      outlet: "EurekAlert!",
      headline: "Glowing reporters show cells repairing broken chromosomes in real time",
      acclaim_quote: "… could change how researchers test the safety of new drugs",
      acclaim_quote_verification: "verified",
      readership_quote: "More than 100 news releases are added daily to the EurekAlert!",
      readership_quote_verification: "verified",
      readership_evidence: "ev-about-outlet",
      featured: "yes",
    },
    evidenceItemIds: ["ev-news1"],
  }),
  row({
    criterionKey: "records",
    tableKey: "media_coverage",
    rowIndex: 1,
    values: {
      pub_row_id: "p3",
      outlet: "ScienceDaily",
      headline: "Reporters light up DNA repair",
      acclaim_quote: "… could change how researchers test the safety of new drugs",
      acclaim_quote_verification: "verified",
    },
    evidenceItemIds: ["ev-news2"],
  }),
  // B3
  row({
    criterionKey: "major_significance",
    tableKey: "citing_works",
    values: {
      pub_row_id: "p1",
      commentary: "Norwegian researchers built their research investigation on my findings",
      excerpt: "as previously described by Doe et al.",
      excerpt_verification: "verified",
    },
    evidenceItemIds: ["ev-cite1"],
  }),
  // B4
  row({
    criterionKey: "records",
    tableKey: "quotes",
    values: {
      subject_type: "journal",
      subject: "Nature communications",
      subject_key: "nature communications",
      kind: "significance",
      quote: "advances of significance to specialists within each field",
      emphasis: "advances of significance",
      source_evidence: "ev-about-ns",
      verification: "verified",
    },
  }),
  // B6
  row({
    criterionKey: "major_significance",
    tableKey: "selective_recognitions",
    values: {
      pub_row_id: "p2",
      keyword: "cell migration and mechanotransduction",
      results_count: "2917",
      search_evidence: "ev-search",
      authors: "R. T. Alvarez et al.",
      selected_count: "84",
      highlight_evidence: "ev-review-paper",
    },
  }),
  // Metrics (B7, B8, B11, B12)
  metric("p1", { rcr: "1.67", citations: "60", influential: "2", fcr: "5.16", fcr_acclaim: "extremely highly cited", fcr_evidence: "ev-fcr1" }),
  metric("p2", { rcr: "1.28", citations: "40", influential: "0", fcr: "5.84", fcr_acclaim: "extremely highly cited", fcr_evidence: "ev-fcr1" }),
  metric("p3", { rcr: "0.80", citations: "20", influential: "1", fcr: "2.71", fcr_acclaim: "highly cited", fcr_evidence: "ev-fcr1" }),
  // B9
  row({
    criterionKey: "major_significance",
    tableKey: "perspectives",
    values: {
      pub_row_id: "p2",
      authors: "Professor A and Professor B from Example University",
      quote: "This elegant study advances our understanding",
      quote_emphasis: "elegant study",
      quote_verification: "verified",
    },
    evidenceItemIds: ["ev-persp"],
  }),
  // B10
  row({
    criterionKey: "major_significance",
    tableKey: "f1000_recommendations",
    values: {
      pub_row_id: "p2",
      quote: "has been recommended in F1000Prime as being of special significance in its field",
      quote_emphasis: "special significance",
      quote_verification: "verified",
    },
    evidenceItemIds: ["ev-f1000"],
  }),
  // B12
  ...[
    ["Bruce A. Beutler", "20190135", "52", "1.00"],
    ["Michael Rosbash", "20471351", "48", "0.93"],
    ["Craig C. Mello", "20059995", "37", "0.74"],
  ].map(([laureate, pmid, citations, rcr]) =>
    row({ criterionKey: "major_significance", tableKey: "nobel_papers", values: { laureate: laureate!, pmid: pmid!, journal: "J", citations: citations!, rcr: rcr! } }),
  ),
];

const INPUTS = {
  // Written by the citations job (OpenAlex, Europe PMC, Semantic Scholar).
  openalex_total: "512",
  openalex_citing_works: "447",
  openalex_evidence: "ev-gs",
  citing_institutes: "587",
  citing_countries: "47",
  citing_continents: "North America, Europe, Asia and Oceania",
  citing_fields: "12",
  citing_funders: "40",
  notable_institutions: "Harvard University, Columbia University and Cornell University",
  citing_country_counts: JSON.stringify([
    { code: "US", count: 120 },
    { code: "CN", count: 60 },
    { code: "DE", count: 20 },
    { code: "AU", count: 5 },
  ]),
  icite_evidence: "ev-icite",
  nobel_year: "2010",
  nobel_field: "cell and molecular biology",
  nobel_citations_evidence: "ev-nobel-cites",
  nobel_rcr_evidence: "ev-nobel-rcr",
};

function input(rows = ROWS, inputs: Record<string, string> = INPUTS): DraftInput {
  return {
    criterionKey: "major_significance",
    profile: toApplicantProfile(resolveApplicantRecord({ records: { full_name: "Test Persona", field_of_expertise: "cell and molecular biology" } })),
    inputs,
    rowsByTable: groupRowsByTable(rows),
    evidence: EVIDENCE,
  };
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

const draft = draftSection(input());
const body = text(resolveForPreview(draft.blocks, EVIDENCE, undefined, UPLOAD_ORDER));

describe("IV.B major significance", () => {
  it("has no critical grounding warnings", () => {
    expect(draft.warnings.filter((w) => w.level === "critical")).toEqual([]);
  });

  it("B1 media commentary: summary table, outlet table and featured example", () => {
    expect(body).toContain("My original contributions have provoked widespread commentary in national or international media");
    expect(body).toContain("The paper I published in scientific journals provoked widespread commentary in national and international media [Table 1].");
    expect(body).toContain("1 | Nature communications [Exhibit 3] | 12 news outlets discussed this paper [Exhibit 4]");
    expect(body).toContain("[Table 2: The paper I published in Nature communications provoked widespread media attention]");
    expect(body).toContain(
      "I published a paper in Nature communications [Exhibit 3], which was covered by EurekAlert! in an article entitled, “Glowing reporters show cells repairing broken chromosomes in real time” [Exhibit 5]. EurekAlert! describes its reach as follows: “More than 100 news releases are added daily to the EurekAlert!” [Exhibit 7].\nThe fact that such a major media outlet chose to highlight my research paper indicates the major significance of my research findings.",
    );
  });

  it("B2 citation history from the citation analysis, with the world map", () => {
    expect(body).toContain(
      "As per the record from OpenAlex, an open index of the world’s scholarly literature, my work has been cited a total of 512 times by 447 publications [Exhibit 8]. The scientists who have cited my work hail from 587 institutes spread across 47 different countries and territories, which are distributed throughout North America, Europe, Asia and Oceania [Figure 1]. Therefore, I conclude my work has received international acclaim.",
    );
    expect(body).toContain("Moreover, researchers working in 12 fields – whose work has been funded by 40 funding agencies worldwide – have cited my papers");
    expect(body).toContain("Finally, researchers working in top-tier institutions such as Harvard University, Columbia University and Cornell University cited my work");
    expect(body).toContain("[Figure 1: The geographical distribution of the citations my work has received]");
    expect(body).not.toMatch(/Google Scholar|Web of Science/);
  });

  it("B3 widely cited: Policy Manual quote, table and Appendix A reference", () => {
    expect(body).toContain("The USCIS Policy Manual reads, “Criterion 5: The person’s original scientific,");
    expect(body).toContain("may be probative of the significance of the person’s contributions to the field of endeavor.” [Exhibit 12].");
    expect(body).toContain("As summarized in Table 3 and Appendix A, my research has been widely followed by my peers all over the world.");
    expect(body).toContain("1 | Norwegian researchers built their research investigation on my findings | Exhibit 11");
    expect(text(resolveForPreview(appendixBlocks(input()), EVIDENCE, undefined, UPLOAD_ORDER))).toContain(
      "1. Norwegian researchers built their research investigation on my findings\n“as previously described by Doe et al.” [Exhibit 11].",
    );
  });

  it("B4 journal significance example", () => {
    expect(body).toContain(
      "I published a paper in Nature communications [Exhibit 3]. Editorial policy of the journal states, “advances of significance [emphasis added] to specialists within each field” [Exhibit 13]. Given Nature communications’ commitment to publishing significant research",
    );
  });

  it("B6 selective recognition", () => {
    // One paragraph: the search, who highlighted the paper (citing their review), then the conclusion.
    expect(body).toContain(
      "A PubMed search using the keyword “cell migration and mechanotransduction” yielded 2917 results [Exhibit 14]. Out of these 2917 results, R. T. Alvarez et al. chose to highlight only 84 articles that were deemed impactful, including one of my own [Exhibit 2], in their review [Exhibit 15]. The inclusion of my paper among the 84 selected from 2917 indicates",
    );
  });

  it("B7 RCR lists only RCR > 1, highest first", () => {
    expect(body).toContain(
      "As shown in Table 4, two of my peer-reviewed works have higher citation impact than the average NIH-funded article published in the same field and year (i.e. their RCR is >1.0; iCite tool) [Exhibit 17].",
    );
    expect(body).toContain("“Two of my peer-reviewed works have higher citation impact");
    expect(body).toContain("1 | 19000101 | 2010 | Antimicrobial agents and chemotherapy | 1.67\n2 | 19000102 | 2016 | eLIFE | 1.28");
    expect(body).not.toContain("| 0.80");
  });

  it("B8 Semantic Scholar lists papers with influential citations", () => {
    expect(body).toContain("“Semantic Scholar identifies citations where the cited publication has a significant impact [emphasis added]");
    expect(body).toContain("Table 5, which highlights my publications with highly influential citations (Source: Semantic Scholar), further solidifies");
    expect(body).toContain("1 | 2010 | Antimicrobial agents and chemotherapy | A transporter family in yeast\n2 | 2021 | Nature communications");
  });

  it("B9 FCR average, top paper and acclaim counts", () => {
    expect(body).toContain(
      "my publications demonstrate an average FCR of 4.57, indicating that they have received approximately 5 times more citations compared to similarly-aged articles in their subject area. The FCR of the paper I published in eLIFE is 5.84",
    );
    expect(body).toContain(
      "According to the objective evidence from Dimensions, 2 of my papers received the acclaim, “extremely highly cited”, and one of my papers received the acclaim, “highly cited” [Table 6].",
    );
    expect(body).toContain(" |  |  | Average | 4.57");
  });

  it("B12 Nobel comparison: averages and the 'none higher' claim only when true", () => {
    expect(body).toContain("Citations to my paper are comparable to citations to 3 Nobel laureates’ papers published in the same year");
    expect(body).toContain(
      "the average number of citations received by these 3 papers co-authored by Nobel laureates is 45.7, whereas my paper received 60 citations [Exhibit 23]. In fact, none of the papers listed in Table 7 authored by Nobel laureates had higher citations than mine.",
    );
    expect(body).toContain("My paper’s RCR of 1.67 is higher than the average RCR of 0.89 for the papers authored by Nobel laureates.");
    expect(body).toContain("Test Persona | 19000101 | Antimicrobial agents and chemotherapy | 60 | 1.67");
    expect(body).toContain("[Figure 2: Comparative citations of 3 Nobel laureates’ papers and my paper published in 2010]");
    const chart = draft.blocks.flatMap((b) => (b.kind === "figure" && b.figure.chart?.type === "nobel" ? [b.figure.chart] : []))[0];
    expect(chart).toEqual({
      type: "nobel",
      bars: [
        // The reference's order: laureates, then mine, then laureates.
        { label: "Bruce A. Beutler", citations: 52, rcr: 1, mine: false },
        { label: "Craig C. Mello", citations: 37, rcr: 0.74, mine: false },
        { label: "Test Persona", citations: 60, rcr: 1.67, mine: true },
        { label: "Michael Rosbash", citations: 48, rcr: 0.93, mine: false },
      ],
    });
  });

  it("leaves the Nobel comparison out when my paper does not beat the average", () => {
    const rows = ROWS.map((r) =>
      r.tableKey === "publication_metrics" && r.values.pub_row_id === "p1"
        ? { ...r, values: { ...r.values, citations: "30" } }
        : r,
    );
    const result = draftSection(input(rows));

    expect(text(result.blocks)).not.toContain("Nobel laureates’ papers");
    expect(result.warnings.some((w) => w.message.includes("not more than the laureates' average"))).toBe(true);
  });

  it("drops 'none higher' when a laureate paper has more citations", () => {
    const rows = [
      ...ROWS,
      row({ criterionKey: "major_significance", tableKey: "nobel_papers", values: { laureate: "Paul Greengard", pmid: "20664521", citations: "70", rcr: "1.53" } }),
    ];
    const result = text(draftSection(input(rows)).blocks);

    expect(result).toContain("whereas my paper received 60 citations");
    expect(result).not.toContain("none of the papers");
  });

  it("uses singular wording for one RCR paper and one laureate paper", () => {
    const rows = ROWS.filter(
      (r) =>
        !(r.tableKey === "publication_metrics" && r.values.pub_row_id === "p2") &&
        !(r.tableKey === "nobel_papers" && r.values.laureate !== "Bruce A. Beutler"),
    );
    const result = text(resolveForPreview(draftSection(input(rows)).blocks, EVIDENCE, undefined, UPLOAD_ORDER));

    expect(result).toContain("one of my peer-reviewed works has higher citation impact than the average NIH-funded article published in the same field and year (i.e. its RCR is >1.0; iCite tool)");
    expect(result).toContain("Citations to my paper are comparable to citations to a Nobel laureate\u2019s paper published in the same year");
    expect(result).toContain("the paper co-authored by a Nobel laureate received 52 citations, whereas my paper received 60 citations");
    expect(result).toContain("In fact, the paper authored by a Nobel laureate listed in Table");
    expect(result).toContain("compared to the paper authored by a Nobel laureate, my paper has higher citation impact");
    expect(result).not.toContain("none of the papers");
  });

  it("asks for evidence that is missing instead of inventing a citation", () => {
    const result = draftSection(input(ROWS, { ...INPUTS, icite_evidence: "" }));

    expect(text(result.blocks)).toContain("(i.e. their RCR is >1.0; iCite tool) [needs input].");
    expect(result.warnings.some((w) => w.message === "Attach the NIH iCite printout (press Run on Major significance).")).toBe(true);
  });
});
