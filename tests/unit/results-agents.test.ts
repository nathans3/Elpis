import { describe, expect, it } from "vitest";
import type { DraftBlock, EvidenceRow } from "@/lib/types";
import type { DraftInput } from "@/lib/drafting/context";
import { groupRowsByTable } from "@/lib/drafting/context";
import { resolveApplicantRecord, toApplicantProfile } from "@/lib/records/profile";
import { parseDimensionsDetails, dimensionsDetailsUrl } from "@/lib/research/dimensions-agent";
import { nobelTableOrder, selectNobelPapers, standingOf, type NobelCandidate } from "@/lib/research/nobel-select";
import { favorable, hIndex, selectPeers, windowStats, type PeerCandidate } from "@/lib/research/peers-select";
import { carnegieLevel, qsRank, isUnitedStates } from "@/lib/research/institution-standing";
import { scholarPosition } from "@/lib/research/scholar-rank";
import { acceptanceFrom } from "@/lib/research/rates-agent";
import { jobSignature } from "@/lib/research/job-signature";
import { readPositionsRules } from "@/lib/documents/read";
import { acceptanceRateBlocks, leadingInstitutionBlocks, sustainedReviewBlocks } from "@/lib/drafting/templates/part2";
import { AGENT_TASKS, getTask } from "@/lib/agents/catalog";
import { CLAIMS, getCriterion, listCriteria } from "@/lib/criteria/registry";
import { row } from "../helpers/factories";
import { institutionKey } from "@/lib/pipeline/affiliation";

const text = (blocks: DraftBlock[]) =>
  blocks
    .map((block) =>
      block.kind === "heading"
        ? block.text
        : block.kind === "table"
          ? block.table.rows.map((r) => r.map((c) => c.map((x) => x.text).join("")).join(" | ")).join("\n")
          : block.kind === "paragraph" || block.kind === "pullquote"
            ? block.runs.map((run) => run.text).join("")
            : "",
    )
    .join("\n");

function input(criterionKey: string, rows: EvidenceRow[], inputs: Record<string, string> = {}, records: Record<string, string> = {}): DraftInput {
  return {
    criterionKey,
    profile: toApplicantProfile(resolveApplicantRecord({ records: { full_name: "Test Persona", ...records } })),
    inputs,
    rowsByTable: groupRowsByTable(rows),
    evidence: [],
  };
}

describe("FCR from the public Dimensions page", () => {
  // Text as the public details page prints it (a well-known public paper).
  const page =
    "This publication in Science has been cited 15,274 times. 12% of its citations have been received in the past two years. Compared to other publications in the same field, this publication is extremely highly cited and has received approximately 1240 times more citations than average. View more details in Dimensions 15k Citations 1.8k Recent citations 1240.25 Field Citation Ratio 324.08 Relative Citation Ratio";

  it("reads the FCR, the acclaim and Dimensions' own sentence word for word", () => {
    expect(parseDimensionsDetails(page)).toEqual({
      fcr: 1240.25,
      rcr: 324.08,
      citations: 15274,
      acclaim: "extremely highly cited",
      sentence: "Compared to other publications in the same field, this publication is extremely highly cited and has received approximately 1240 times more citations than average.",
    });
  });

  it("tells 'highly cited' apart and keeps no sentence when there is no acclaim", () => {
    expect(parseDimensionsDetails("Compared to other publications in the same field, this publication is highly cited and has received approximately 3.2 times more citations than average. 3.21 Field Citation Ratio").acclaim).toBe("highly cited");

    const plain = parseDimensionsDetails("Compared to other publications in the same field, this publication has received around the average number of citations. 0.9 Field Citation Ratio");
    expect(plain).toMatchObject({ fcr: 0.9, acclaim: "", sentence: "" });
  });

  it("uses the public page, never the registered-only metrics API", () => {
    expect(dimensionsDetailsUrl({ pmid: "123" })).toBe("https://badge.dimensions.ai/details/pmid/123");
  });
});

describe("Nobel laureates' papers", () => {
  const paper = (laureateId: string, citations: number, fieldMatch = 1, pmid = `${laureateId}-${citations}`): NobelCandidate => ({
    laureateId,
    laureate: `Laureate ${laureateId}`,
    pmid,
    title: "T",
    journal: "J",
    citations,
    fieldMatch,
  });

  it("chooses ten papers by ten laureates whose average sits just below mine, without changing any number", () => {
    const candidates = [
      ...Array.from({ length: 14 }, (_, index) => paper(`L${index}`, 20 + index * 6)),
      paper("L0", 300),
      paper("L1", 9),
      paper("X", 500, 0),
    ];
    const selection = selectNobelPapers(candidates, 60);

    expect(selection.papers).toHaveLength(10);
    expect(new Set(selection.papers.map((entry) => entry.laureateId)).size).toBe(10);
    expect(selection.average).toBeLessThan(60);
    expect(selection.average).toBeGreaterThanOrEqual(45);
    expect(selection.standing).toBe("below");
    selection.papers.forEach((entry) => expect(candidates).toContainEqual(entry));
  });

  it("prefers laureates closest to my field", () => {
    const candidates = [...Array.from({ length: 10 }, (_, index) => paper(`S${index}`, 50, 2)), ...Array.from({ length: 10 }, (_, index) => paper(`O${index}`, 52, 0))];

    expect(selectNobelPapers(candidates, 60).papers.every((entry) => entry.fieldMatch === 2)).toBe(true);
  });

  it("orders the table as the reference does: five laureates, mine, five laureates", () => {
    const laureates = [52, 48, 37, 31, 21, 20, 31, 38, 48, 57].map((citations, index) => ({ citations, id: index }));
    const order = nobelTableOrder(laureates, { citations: 60, id: -1 });

    expect(order).toHaveLength(11);
    expect(order[5]!.id).toBe(-1);
    expect(order.slice(0, 5).map((entry) => entry.citations)).toEqual([57, 48, 38, 31, 21]);
  });

  it("calls a slightly higher average 'comparable' and a much higher one 'above'", () => {
    expect(standingOf(55, 60)).toBe("below");
    expect(standingOf(66, 60)).toBe("comparable");
    expect(standingOf(90, 60)).toBe("above");
  });
});

describe("h-index comparison", () => {
  it("computes the h-index and the figures for a span of years", () => {
    expect(hIndex([10, 8, 5, 4, 3])).toBe(4);
    expect(hIndex([])).toBe(0);
    expect(windowStats([{ year: 2015, citations: 40 }, { year: 2020, citations: 9 }, { year: 2021, citations: 3 }], 2016, 2025)).toEqual({ papers: 2, citations: 12, h: 2 });
  });

  const candidate = (id: string, us: boolean, h: number, extra: Partial<PeerCandidate> = {}): PeerCandidate => ({
    id,
    name: id,
    institution: `${id} University`,
    country: us ? "US" : "GB",
    us,
    prestige: 2,
    ivy: false,
    stats: { papers: 10, citations: 200, h },
    ...extra,
  });

  it("picks five in the U.S. and five abroad, each with an h-index at or below mine (and not far below)", () => {
    const mine = { papers: 15, citations: 348, h: 10 };
    const pool = [
      ...Array.from({ length: 7 }, (_, index) => candidate(`US${index}`, true, 6 + (index % 5))),
      ...Array.from({ length: 7 }, (_, index) => candidate(`EU${index}`, false, 6 + (index % 5))),
      candidate("tooHigh", true, 14),
      candidate("tooLow", false, 2),
      candidate("unknownSchool", true, 9, { prestige: 0 }),
      candidate("ivy", true, 7, { ivy: true, prestige: 3 }),
    ];
    const chosen = selectPeers(pool, mine);

    expect(chosen.filter((entry) => entry.us)).toHaveLength(5);
    expect(chosen.filter((entry) => !entry.us)).toHaveLength(5);
    expect(chosen.every((entry) => favorable(entry.stats, mine))).toBe(true);
    expect(chosen.map((entry) => entry.id)).toContain("ivy");
    expect(chosen.map((entry) => entry.id)).not.toContain("tooHigh");
    expect(chosen.map((entry) => entry.id)).not.toContain("unknownSchool");
  });
});

describe("leading institutions: only a confirmed standing counts", () => {
  it("reads the Carnegie research-activity level", () => {
    expect(carnegieLevel("Doctoral Universities – Very high research activity")).toBe("Very High Research Activity");
    expect(carnegieLevel("R2: Doctoral Universities – High research activity")).toBe("High Research Activity");
    expect(carnegieLevel("Research 1: Very High Spending and Doctorate Production")).toBe("Very High Research Activity");
    expect(carnegieLevel("Master's Colleges & Universities: Larger Programs")).toBeNull();
  });

  it("reads a QS rank only when a number is given", () => {
    expect(qsRank("# 21 QS World University Rankings 2026")).toBe(21);
    expect(qsRank("QS World University Rankings: #43")).toBe(43);
    expect(qsRank("QS World University Rankings")).toBeNull();
    expect(isUnitedStates("United States")).toBe(true);
    expect(isUnitedStates("Canada")).toBe(false);
  });

  it("reads every position from the CV's experience section", () => {
    const positions = readPositionsRules([
      "Curriculum Vitae",
      "Experience",
      "Research Scientist, University of Michigan, Ann Arbor, USA (2020 – present)",
      "Postdoctoral Fellow, University of Toronto, Toronto, Canada (2016 – 2020)",
      "Education",
      "Ph.D., Example University (2015)",
    ]);

    expect(positions).toEqual([
      { employer: "University of Michigan", title: "Research Scientist", start: "2020", end: "", country: "United States", current: true },
      { employer: "University of Toronto", title: "Postdoctoral Fellow", start: "2016", end: "2020", country: "Canada", current: false },
    ]);
  });

  it("argues past positions at confirmed leading institutions, and leaves unconfirmed ones out", () => {
    const rows = [
      row({ criterionKey: "records", tableKey: "employment_history", values: { employer: "Northfield University", title: "Scientist", start: "2021", current: "yes" } }),
      row({ criterionKey: "records", tableKey: "employment_history", values: { employer: "University of Toronto", title: "Postdoctoral Fellow", start: "2016", end: "2020" } }),
      row({ criterionKey: "records", tableKey: "employment_history", values: { employer: "Small College", title: "Lecturer", start: "2014", end: "2016" } }),
      row({ criterionKey: "records", tableKey: "institutions", values: { institution: "Northfield University", institution_key: institutionKey("Northfield University"), carnegie: "Very High Research Activity", carnegie_evidence: "ev-c" } }),
      row({ criterionKey: "records", tableKey: "institutions", values: { institution: "University of Toronto", institution_key: institutionKey("University of Toronto"), world_ranking: "#21 (QS World University Rankings 2026)", ranking_evidence: "ev-qs" } }),
    ];
    const body = text(leadingInstitutionBlocks(input("top_of_field", rows, {}, { employer: "Northfield University", job_title: "Scientist" })));

    expect(body).toContain("I am currently employed as Scientist at Northfield University");
    expect(body).toContain("Previously, I worked as Postdoctoral Fellow at University of Toronto (2016–2020), which is ranked #21 (QS World University Rankings 2026)");
    expect(body).not.toContain("Small College");
  });
});

describe("journals", () => {
  it("finds a journal's position on a Google Scholar Metrics page, never confusing similar names", () => {
    const page = "Publication h5-index h5-median 1. Cell 156 250 2. Cell Reports 98 140 5. Cells 63 89";

    expect(scholarPosition(page, "Cells")).toBe(5);
    expect(scholarPosition(page, "Cell")).toBe(1);
    expect(scholarPosition(page, "Cell Reports")).toBe(2);
    expect(scholarPosition(page, "Nature")).toBeNull();
    expect(scholarPosition("12. Autoimmunity Reviews 80 137 13. The Journal of Immunology 78 102", "Journal of Immunology")).toBe(13);
    expect(scholarPosition("3. Journal of Immunology 78 102", "The Journal of Immunology")).toBe(3);
  });

  it("converts a rejection rate and presents only journals accepting 50% or less", () => {
    expect(acceptanceFrom("rejection", 69)).toBe(31);
    expect(acceptanceFrom("acceptance", 47.9)).toBe(47.9);

    const pub = (journal: string) => row({ criterionKey: "authorship", tableKey: "publications", values: { year: "2020", journal, title: "T", pmid: "1" }, evidenceItemIds: ["ev"] });
    const profile = (journal: string, key: string, rate: string, evidence = "ev-rate") =>
      row({ criterionKey: "records", tableKey: "journal_profiles", values: { journal, journal_key: key, acceptance_rate: rate, acceptance_evidence: evidence } });
    const body = text(
      acceptanceRateBlocks(
        input("top_of_field", [pub("Autophagy"), pub("PLoS One"), pub("Open Journal"), profile("Autophagy", "autophagy", "31"), profile("PLoS One", "plos one", "47.9"), profile("Open Journal", "open journal", "80")]),
      ),
    );

    expect(body).toContain("I have successfully published my findings in several highly selective journals, each with very low acceptance rates. The acceptance rates of the journals where my research has been published range from 31% to 47.9%");
    expect(body).not.toContain("Open Journal");
  });

  it("builds the sustained-review examples from the reviews and journal-level quotations (no publisher profiles)", () => {
    const review = (journal: string, year: string) => row({ criterionKey: "judging", tableKey: "manuscript_reviews", values: { journal, year, manuscript_title: "M", completion_pdf: `ev-${journal}-${year}` } });
    const rows = [
      review("Cells", "2021"),
      review("International Journal of Molecular Sciences", "2022"),
      review("Immuno", "2022"),
      review("Immuno", "2023"),
      row({ criterionKey: "records", tableKey: "journal_profiles", values: { journal: "Cells", journal_key: "cells", publisher: "MDPI" } }),
      row({ criterionKey: "records", tableKey: "journal_profiles", values: { journal: "International Journal of Molecular Sciences", journal_key: "international journal of molecular sciences", publisher: "MDPI" } }),
      row({ criterionKey: "records", tableKey: "quotes", values: { subject_type: "journal", subject_key: "cells", kind: "reviewer_criteria", quote: "Reviewers should have made a significant contribution to the field", source_evidence: "ev-mdpi", verification: "verified" } }),
      row({ criterionKey: "records", tableKey: "quotes", values: { subject_type: "journal", subject_key: "immuno", kind: "expert_review", quote: "it will be assigned to at least two independent experts", source_evidence: "ev-immuno", verification: "verified" } }),
    ];
    const body = text(sustainedReviewBlocks(input("sustained_acclaim", rows)));

    expect(body).toContain("Example 1: MDPI Journals");
    expect(body).toContain("I have been repeatedly invited – two times so far – to review manuscripts submitted to MDPI journals");
    expect(body).toContain("Example 2: Immuno");
    expect(body).toContain("“it will be assigned to at least two independent experts”");
  });
});

describe("results stay current", () => {
  it("re-runs a job only when the data it reads changes", () => {
    const pub = (pmid: string) => row({ criterionKey: "authorship", tableKey: "publications", values: { pmid, journal: "J", year: "2020" } });
    const before = jobSignature("citations", [pub("1"), pub("2")], {});

    expect(jobSignature("citations", [pub("2"), pub("1")], {})).toBe(before);
    expect(jobSignature("citations", [pub("1"), pub("2"), pub("3")], {})).not.toBe(before);
    // Reviews do not feed the citation research.
    expect(jobSignature("citations", [pub("1"), pub("2"), row({ tableKey: "manuscript_reviews", values: { journal: "X", year: "2021" } })], {})).toBe(before);
  });
});

describe("results-only sections and removed sections", () => {
  it("has no Awards and prizes, competitive fellowships or competitive funding", () => {
    expect(listCriteria().map((criterion) => criterion.key)).not.toContain("awards");
    expect(CLAIMS.map((claim) => claim.key)).not.toContain("awards");
    expect(AGENT_TASKS.filter((task) => ["fellowships", "funding", "awards_table"].includes(task.id))).toEqual([]);
    expect(getCriterion("sustained_acclaim")!.tables).toEqual([]);
  });

  it("asks the user to type nothing for FCR, Nobel, percentiles, h-index or sustained reviews", () => {
    for (const [criterion, id] of [
      ["major_significance", "fcr"],
      ["major_significance", "nobel_comparison"],
      ["top_of_field", "beamplot"],
      ["top_of_field", "peer_comparison"],
      ["sustained_acclaim", "sustained_reviews"],
    ] as const) {
      expect(getTask(criterion, id)!.inputIds ?? []).toEqual([]);
    }

    expect(getCriterion("major_significance")!.inputs).toEqual([]);
    expect(getCriterion("top_of_field")!.inputs).toEqual([]);
    expect(getTask("sustained_acclaim", "sustained_reviews")!.sources).toEqual([]);
    expect(getTask("top_of_field", "ranking_journals")!.sources.map((source) => source.tableKey)).toEqual(["journal_rankings"]);
  });
});
