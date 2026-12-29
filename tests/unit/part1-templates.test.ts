import { describe, expect, it } from "vitest";
import type { DraftBlock, EvidenceRow } from "@/lib/types";
import type { DraftInput } from "@/lib/drafting/context";
import { groupRowsByTable } from "@/lib/drafting/context";
import { draftSection } from "@/lib/drafting/engine";
import { assemblePetition, canExport, resolveForPreview } from "@/lib/documents/assemble";
import { resolveApplicantRecord, toApplicantProfile } from "@/lib/records/profile";
import { evidence, row } from "../helpers/factories";
import { buildExhibitMap } from "@/lib/exhibits/engine";

/**
 * Golden tests for the Part 1 templates (II, III, IV.A): the rendered text
 * must match the reference petition's wording with the fixture's facts.
 */

const ev = (id: string) => evidence({ id, title: id });
const EVIDENCE = [
  "ev-decision",
  "ev-pub1",
  "ev-pub2",
  "ev-pub3",
  "ev-rev1",
  "ev-rev2",
  "ev-rev3",
  "ev-board",
  "ev-about-board",
  "ev-poster",
  "ev-news",
  "ev-about-plos",
  "ev-about-jem",
].map((id, index) => evidence({ id, title: id, orderIndex: index }));

/** Wording tests use upload-order exhibit numbers; citation order is tested in exhibit-numbering. */
const UPLOAD_ORDER = buildExhibitMap(EVIDENCE);

const records = {
  full_name: "Dr. Test Persona",
  field_of_expertise: "cell and molecular biology",
  prior_decision: "ev-decision",
  prior_officer_id: "XM0000",
};

function pub(id: string, index: number, journal: string, title: string, evidenceId: string): EvidenceRow {
  return row({ id, criterionKey: "authorship", tableKey: "publications", rowIndex: index, values: { year: "2012", journal, title }, evidenceItemIds: [evidenceId] });
}

function quote(subject: string, kind: string, text: string, source: string, verification = "verified", emphasis = ""): EvidenceRow {
  return row({
    criterionKey: "records",
    tableKey: "quotes",
    values: {
      subject_type: "journal",
      subject,
      subject_key: subject.toLowerCase(),
      kind,
      quote: text,
      emphasis,
      source_evidence: source,
      verification,
    },
  });
}

function finding(criterion: string, kind: string, text: string, verification = "verified"): EvidenceRow {
  return row({
    criterionKey: "records",
    tableKey: "prior_findings",
    values: { criterion, kind, quote: text, quote_verification: verification },
  });
}

const BASE_ROWS: EvidenceRow[] = [
  pub("p1", 0, "PLoS One", "Cytoskeletal tension guides nuclear positioning", "ev-pub1"),
  pub("p2", 1, "PLoS One", "Chromatin compaction across developmental stages", "ev-pub2"),
  pub("p3", 2, "Journal of Experimental Medicine", "Metabolic rewiring of fibroblasts drives tissue scarring", "ev-pub3"),
  row({ criterionKey: "judging", tableKey: "manuscript_reviews", rowIndex: 0, values: { year: "2021", journal: "PeerJ", manuscript_title: "Heat stress responses" }, evidenceItemIds: ["ev-rev1"] }),
  row({ criterionKey: "judging", tableKey: "manuscript_reviews", rowIndex: 1, values: { year: "2021", journal: "PeerJ", manuscript_title: "Membrane repair after injury" }, evidenceItemIds: ["ev-rev2"] }),
  row({ criterionKey: "judging", tableKey: "manuscript_reviews", rowIndex: 2, values: { year: "2022", journal: "Cells", manuscript_title: "Mitochondrial quality control" }, evidenceItemIds: ["ev-rev3"] }),
  row({ criterionKey: "judging", tableKey: "editorial_boards", values: { journal: "Journal of Example Cell Biology", role: "Editorial Board" }, evidenceItemIds: ["ev-board"] }),
  quote("Journal of Example Cell Biology", "about", "a peer-reviewed, open access journal", "ev-about-board"),
  quote("PLoS One", "originality", "PLOS ONE welcomes original research submissions from the natural sciences …", "ev-about-plos", "verified", "original"),
  quote("Journal of Experimental Medicine", "originality", "Journal of Experimental Medicine (JEM) is a broad journal that publishes papers providing novel conceptual insight … interested in original findings", "ev-about-jem", "verified", "novel | original"),
  finding("judging", "meets_criterion", "The beneficiary has reviewed manuscripts for several scientific journals. The evidence submitted satisfies this criterion"),
  finding("original_contributions", "publication_originality", "Publication in a peer-reviewed journal may show that the research is original"),
  row({
    criterionKey: "records",
    tableKey: "media_coverage",
    values: {
      pub_row_id: "p3",
      outlet: "EurekAlert!",
      headline: "Glowing reporters show cells repairing DNA",
      novelty_quote: "The scientists built a novel fluorescent reporter called a “RepairLight”",
      novelty_emphasis: "novel",
      novelty_quote_verification: "verified",
    },
    evidenceItemIds: ["ev-news"],
  }),
];

function input(criterionKey: string, rows: EvidenceRow[] = BASE_ROWS): DraftInput {
  return {
    criterionKey,
    profile: toApplicantProfile(resolveApplicantRecord({ records })),
    inputs: {},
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
          ? `[table ${block.table.caption}]`
          : block.kind === "bullets"
            ? block.items.map((item) => item.map((r) => r.text).join("")).join("\n")
            : block.kind === "figure"
              ? `[${block.figure.caption}]`
              : block.runs.map((r) => r.text).join(""),
    )
    .join("\n");
}

function rendered(criterionKey: string, rows?: EvidenceRow[]): { body: string; warnings: string[]; critical: number } {
  const draft = draftSection(input(criterionKey, rows));

  return {
    body: text(resolveForPreview(draft.blocks, EVIDENCE, undefined, UPLOAD_ORDER)),
    warnings: draft.warnings.map((w) => w.message),
    critical: draft.warnings.filter((w) => w.level === "critical").length,
  };
}

describe("II. Judging", () => {
  const { body, critical } = rendered("judging");

  it("II.A reviews table, counts, both regulation clauses and the pull quote", () => {
    expect(body).toContain("Evidences of my participation as a reviewer of manuscripts");
    expect(body).toContain("[table Table 1: Summary of my participation as a reviewer of manuscripts]");
    expect(body).toContain(
      "I reviewed 3 manuscripts submitted to 2 journals [Table 1]. Letters and/or e-mails from the journal publishing group indicate that I completed the task of reviewing the manuscripts listed in Table 1. Therefore, I satisfy the clause, “[e]vidence of my participation, …, as a judge of the work of others [emphasis added]…”. Since I reviewed the manuscripts independently, I satisfy the clause, “[e]vidence of my participation, … individually [emphasis added], … as a judge of the work of others…”.",
    );
    expect(body).toContain("“I reviewed 3 manuscripts submitted to 2 journals”");
    expect(critical).toBe(0);
  });

  it("II.B editorial board example quotes the journal's own description", () => {
    expect(body).toContain("Example 1: Journal of Example Cell Biology");
    expect(body).toContain(
      "I serve on the Editorial Board of the peer-reviewed international journal, Journal of Example Cell Biology [Exhibit 8], which is “a peer-reviewed, open access journal” [Exhibit 9].",
    );
  });

  it("II.C quotes the prior decision with the officer id", () => {
    expect(body).toContain("USCIS has previously concluded that I met the criterion in accordance with 8 CFR §204.5(h)(3)(iv)");
    expect(body).toContain(
      "Finally, Officer XM0000, who evaluated my previous I-140 petition concluded, “The beneficiary has reviewed manuscripts for several scientific journals. The evidence submitted satisfies this criterion” [Exhibit 1].",
    );
  });

  it("leaves out a finding that was not found in the decision PDF", () => {
    const rows = BASE_ROWS.map((r) =>
      r.tableKey === "prior_findings" && r.values.criterion === "judging"
        ? { ...r, values: { ...r.values, quote_verification: "not_found" } }
        : r,
    );
    const result = rendered("judging", rows);

    expect(result.body).not.toContain("USCIS has previously concluded");
    expect(result.warnings.some((w) => w.includes("not found in the decision PDF"))).toBe(true);
  });

  it("asks for the about-quote when it is missing", () => {
    const result = rendered("judging", BASE_ROWS.filter((r) => !(r.tableKey === "quotes" && r.values.kind === "about")));

    expect(result.body).toContain("Journal of Example Cell Biology [Exhibit 8].");
    expect(result.warnings.some((w) => w.includes("No description of Journal of Example Cell Biology yet"))).toBe(true);
  });
});

describe("III. Authorship", () => {
  it("III.A table, the authorship paragraph and the pull quote", () => {
    const { body } = rendered("authorship");

    expect(body).toContain("Evidence of my authorship of original articles in scientific journals");
    expect(body).toContain(
      "Table 1 summarizes the evidence of my authorship of scholarly articles in scientific journals. I have published 3 original scientific articles in 2 journals. Therefore, I satisfy the clause, “[e]vidence of my authorship of scholarly articles”.",
    );
    expect(body).toContain("“I authored 3 original research articles in peer-reviewed, scientific journals”");
  });

  it("III.B single poster with venue and verified award wording", () => {
    const rows = [
      ...BASE_ROWS,
      row({
        criterionKey: "authorship",
        tableKey: "presentations",
        values: {
          year: "2019",
          conference: "Great Lakes Cell Biology Symposium (GLCBS)",
          venue: "the Example Convention Center, Chicago, IL",
          presentation_type: "poster",
          abstract_title: "Mitochondrial fission sets the pace of muscle stem cell aging",
          award: "Young Investigator Award finalist",
          award_quote: "for outstanding … research by an early-career scientist",
          award_quote_verification: "verified",
        },
        evidenceItemIds: ["ev-poster"],
      }),
    ];
    const { body, critical } = rendered("authorship", rows);

    expect(body).toContain("Evidence of my poster presentation in scientific congress");
    expect(body).toContain(
      "I presented a poster entitled, “Mitochondrial fission sets the pace of muscle stem cell aging” at the 2019 Great Lakes Cell Biology Symposium (GLCBS) held at the Example Convention Center, Chicago, IL [Exhibit 10], for which I received the Young Investigator Award finalist “for outstanding … research by an early-career scientist” [Exhibit 10].",
    );
    expect(body).toContain("Therefore, I satisfy the clause, “[e]vidence of my authorship of scholarly articles”.");
    expect(critical).toBe(0);
  });

  it("III.B several presentations become a table with counts", () => {
    const pres = (i: number, conference: string, type: string) =>
      row({ criterionKey: "authorship", tableKey: "presentations", rowIndex: i, values: { year: "2020", conference, presentation_type: type, abstract_title: `Abstract ${i}` }, evidenceItemIds: ["ev-poster"] });
    const { body } = rendered("authorship", [...BASE_ROWS, pres(0, "AAI", "poster"), pres(1, "AAI", "poster"), pres(2, "Keystone", "talk")]);

    // Table 2 now: the unique-journals list is no longer printed.
    expect(body).toContain("[table Table 2: List of my presentations in scientific congresses]");
    expect(body).toContain("I presented 2 posters and 1 talk at 2 scientific congresses [Table 2].");
  });
});

describe("IV.A. Original contributions", () => {
  const { body, warnings, critical } = rendered("original_contributions");

  it("IV.A1 media novelty with the outlet's verified sentence", () => {
    expect(body).toContain("News media covering my research findings specifically highlighted the novelty of my research findings");
    expect(body).toContain(
      "I published a paper in Journal of Experimental Medicine [Exhibit 4]. EurekAlert!, a news outlet that covered this publication, acclaimed, “The scientists built a novel [emphasis added] fluorescent reporter called a “RepairLight”” [Exhibit 11].",
    );
    expect(body).toContain(
      "Since the news outlet covering my publication explicitly recognized the novelty of my research finding, I respectfully request that it be considered as evidence of my original scientific contribution.",
    );
  });

  it("IV.A2 journal examples, most-published first, with the summary", () => {
    expect(body).toContain(
      "The journals where I have published my work accept only original scientific work, as supported by 2 examples below.",
    );
    expect(body).toContain("Example 1: PLoS One");
    expect(body).toContain(
      "I published 2 papers in PLoS One [Exhibits 2, 3]. Editorial policy of the journal states, “PLOS ONE welcomes original [emphasis added] research submissions from the natural sciences …” [Exhibit 12]. Since PLoS One prioritizes originality in its publications, given that I have published my findings in this journal, my contributions stand as evidence of my original scientific work.",
    );
    expect(body).toContain("Example 2: Journal of Experimental Medicine");
    expect(body).toContain(
      "papers providing novel [emphasis added] conceptual insight … interested in original [emphasis added] findings” [Exhibit 13]. Given that Journal of Experimental Medicine mandates originality as a criterion for publication acceptance, and considering I have successfully published a paper in Journal of Experimental Medicine, my publication therein stands as clear evidence of my original research contribution.",
    );
    expect(body).toContain(
      "Based on the evidence provided, my publications in journals such as PLoS One and Journal of Experimental Medicine serve as examples of my original scientific contribution, as these journals exclusively accept original research work.",
    );
  });

  it("IV.A3 USCIS acknowledgment example", () => {
    expect(body).toContain("USCIS acknowledged my original scientific contribution");
    expect(body).toContain(
      "Officer XM0000, who evaluated my previous I-140 petition concluded, “Publication in a peer-reviewed journal may show that the research is original” [Exhibit 1]. I have published 3 papers in scientific journals [Table (numbered in the full petition)]. Since publication alone may serve as evidence of originality, and I have published 3 papers in scientific journals, it appears that USCIS finds merit in the originality of my research contribution.",
    );
    expect(critical).toBe(0);
    expect(warnings).toEqual(expect.any(Array));
  });
});

describe("criterion closings in the assembled petition", () => {
  it("each Part 1 section ends with its ordinal and the IV.A table ref resolves across sections", () => {
    const rowsByKey = groupRowsByTable(BASE_ROWS);
    const drafts = ["judging", "authorship", "original_contributions"].map((key) =>
      draftSection({ ...input(key), rowsByTable: rowsByKey }),
    );
    const petition = assemblePetition({
      title: "Petition",
      applicant: toApplicantProfile(resolveApplicantRecord({ records })),
      drafts,
      evidence: EVIDENCE,
      inputs: { records },
    });
    const sections = petition.sections.map((section) => text(section.blocks));

    expect(sections[0]).toMatch(/Therefore, I conclude, in accordance with 8 CFR §204\.5\(h\)\(3\)\(iv\), I have met the first criterion\.$/);
    expect(sections[1]).toMatch(/I have met the second criterion\.$/);
    // IV has originality evidence (IV.A) but none of major significance
    // (IV.B), so the criterion is not claimed and export is blocked.
    expect(sections[2]).not.toMatch(/I have met the third criterion/);
    expect(petition.incompleteClaims).toEqual(["original_contributions"]);
    expect(petition.warnings.some((warning) => warning.level === "critical" && /has no evidence yet/.test(warning.message))).toBe(true);
    expect(canExport(petition)).toBe(false);
    // IV.A3 cites the publications table numbered in section III.
    expect(sections[2]).toContain("I have published 3 papers in scientific journals [Table 2].");
  });
});

void ev;
