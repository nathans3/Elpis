import { describe, expect, it } from "vitest";
import type { DraftBlock, EvidenceRow } from "@/lib/types";
import type { DraftInput } from "@/lib/drafting/context";
import { groupRowsByTable } from "@/lib/drafting/context";
import { resolveApplicantRecord, toApplicantProfile } from "@/lib/records/profile";
import { citationTotals, mergeCiting, type CitingWork } from "@/lib/research/citations-agent";
import { continentOf, continentsOf } from "@/lib/research/continents";
import { prestigeOf } from "@/lib/research/prestige";
import { featuredCitations, shortlistCitations, type CitingCandidate } from "@/lib/research/citation-shortlist";
import { renderChartSvg } from "@/lib/figures/charts";
import { citedByOthersBlocks, citationHistoryBlocks, reviewerCriteriaBlocks } from "@/lib/drafting/templates/significance";
import { conferenceOriginalityBlocks } from "@/lib/drafting/templates/part1";
import { AGENT_TASKS, getTask } from "@/lib/agents/catalog";
import { partStatus } from "@/lib/agents/part-status";
import { getCriterion } from "@/lib/criteria/registry";
import { row } from "../helpers/factories";

const work = (overrides: Partial<CitingWork>): CitingWork => ({
  key: "doi:10.1/x",
  pubRowId: "p1",
  title: "A study",
  journal: "J",
  year: 2022,
  doi: "10.1/x",
  pmid: "",
  pmcid: "",
  openalexId: "",
  sourceId: "",
  type: "article",
  authors: [],
  institutions: [],
  countries: [],
  field: "",
  funders: [],
  pdfUrl: "",
  journalScore: 0,
  referencesCount: 0,
  sources: ["OpenAlex"],
  ...overrides,
});

function input(rows: EvidenceRow[], inputs: Record<string, string> = {}): DraftInput {
  return {
    criterionKey: "major_significance",
    profile: toApplicantProfile(resolveApplicantRecord({ records: { full_name: "Test Persona" } })),
    inputs,
    rowsByTable: groupRowsByTable(rows),
    evidence: [],
  };
}

const text = (blocks: DraftBlock[]) =>
  blocks.map((block) => (block.kind === "heading" ? block.text : block.kind === "paragraph" ? block.runs.map((run) => run.text).join("") : "")).join("\n");

const pub = row({ id: "p1", criterionKey: "authorship", tableKey: "publications", values: { year: "2020", journal: "eLife", title: "Paper", pmid: "123" }, evidenceItemIds: ["ev-pub"] });

describe("collecting the papers that cite the petitioner's work", () => {
  it("merges the three sources by DOI, PMID and title, keeping who listed each", () => {
    const merged = mergeCiting(
      "p1",
      [work({ key: "doi:10.1/a", doi: "10.1/a", pmid: "11", title: "Alpha study of things" })],
      [
        { pmid: "11", title: "Alpha study of things", journal: "J", year: 2022 },
        { pmid: "22", title: "Beta study", journal: "K", year: 2023 },
      ],
      [
        { doi: "10.1/A", pmid: "", title: "Alpha study of things", journal: "J", year: 2022 },
        { doi: "", pmid: "", title: "Beta Study", journal: "K", year: 2023 },
        { doi: "", pmid: "", title: "", journal: "", year: 0 },
      ],
    );

    expect(merged).toHaveLength(2);
    expect(merged.find((entry) => entry.pmid === "11")!.sources).toEqual(["OpenAlex", "Europe PMC", "Semantic Scholar"]);
    expect(merged.find((entry) => entry.pmid === "22")!.sources).toEqual(["Europe PMC", "Semantic Scholar"]);
  });

  it("totals citations, institutions, countries, continents and notable universities", () => {
    const totals = citationTotals([
      work({ key: "a", institutions: ["Harvard Medical School"], countries: ["US"], field: "Biology", funders: ["NIH"] }),
      work({ key: "b", institutions: ["University of Tokyo"], countries: ["JP"], field: "Medicine", funders: ["JSPS"] }),
      // The same paper citing a second publication counts as a second citation.
      work({ key: "b", pubRowId: "p2", institutions: ["University of Tokyo"], countries: ["JP"] }),
      work({ key: "c", institutions: ["University of Sao Paulo"], countries: ["BR"] }),
    ]);

    expect(totals.citations).toBe(4);
    expect(totals.citingWorks).toBe(3);
    expect(totals.countries.size).toBe(3);
    expect(totals.continents).toEqual(["North America", "South America", "Asia"]);
    expect(totals.notable).toContain("Harvard University");
  });

  it("maps countries to continents", () => {
    expect(continentOf("SG")).toBe("Asia");
    expect(continentOf("AU")).toBe("Oceania");
    expect(continentOf("BR")).toBe("South America");
    expect(continentOf("DE")).toBe("Europe");
    expect(continentOf("ZA")).toBe("Africa");
    expect(continentsOf(["JP", "US", "FR", "US"])).toEqual(["North America", "Europe", "Asia"]);
  });

  it("recognizes prestigious institutions, Ivy League first", () => {
    expect(prestigeOf(["Dept. of Biology, Harvard University, Cambridge, MA"])?.ivy).toBe(true);
    expect(prestigeOf(["Small Regional College"])).toBeNull();
  });
});

describe("choosing which citing papers to present", () => {
  const candidate = (key: string, countries: string[], institutions: string[], extra: Partial<CitingCandidate> = {}): CitingCandidate => ({
    key,
    pubRowId: "p1",
    year: 2023,
    countries,
    institutions,
    journalScore: 0.3,
    hasFullText: true,
    ...extra,
  });

  it("spreads the shortlist over countries and continents and prefers well-known institutions", () => {
    const picks = shortlistCitations(
      [
        candidate("us1", ["US"], ["Some US College"]),
        candidate("us2", ["US"], ["Another US College"]),
        candidate("us3", ["US"], ["Third US College"]),
        candidate("jp", ["JP"], ["University of Tokyo"]),
        candidate("au", ["AU"], ["University of Melbourne"]),
        candidate("br", ["BR"], ["University of Sao Paulo"]),
        candidate("harvard", ["US"], ["Harvard University"]),
      ],
      { size: 4, perPaperMax: 10, now: 2024 },
    ).map((entry) => entry.key);

    expect(picks).toHaveLength(4);
    expect(picks).toContain("harvard");
    expect(picks).toEqual(expect.arrayContaining(["jp", "au", "br"]));
  });

  it("keeps at most the requested size and passes over papers without full text when others exist", () => {
    const many = Array.from({ length: 40 }, (_, index) => candidate(`c${index}`, ["US"], [`College ${index}`], { hasFullText: index % 2 === 0 }));
    const picks = shortlistCitations(many, { size: 25, perPaperMax: 30, now: 2024 });

    expect(picks).toHaveLength(25);
    expect(picks.slice(0, 20).every((entry) => entry.hasFullText)).toBe(true);
  });

  it("features the papers that cite the work most, in results or discussion, with a checked excerpt", () => {
    const featured = featuredCitations(
      [
        { key: "intro", timesCited: 1, sections: ["Introduction"], relevance: 2, hasExcerpt: true },
        { key: "results", timesCited: 5, sections: ["Results", "Discussion"], relevance: 5, hasExcerpt: true },
        { key: "methods", timesCited: 3, sections: ["Methods"], relevance: 4, hasExcerpt: true },
        { key: "unchecked", timesCited: 9, sections: ["Results"], relevance: 5, hasExcerpt: false },
      ],
      2,
    ).map((use) => use.key);

    expect(featured).toEqual(["results", "methods"]);
  });
});

describe("drafting from the citation research", () => {
  it("writes the citation history from the analysis and draws the world map", () => {
    const blocks = citationHistoryBlocks(
      input([pub], {
        openalex_total: "120",
        openalex_evidence: "ev-analysis",
        citing_institutes: "80",
        citing_countries: "3",
        citing_continents: "North America, Europe and Asia",
        citing_country_counts: JSON.stringify([
          { code: "US", count: 10 },
          { code: "DE", count: 4 },
          { code: "JP", count: 2 },
        ]),
      }),
    );
    const figure = blocks.find((block) => block.kind === "figure");

    expect(text(blocks)).toContain("my work has been cited a total of 120 times");
    expect(text(blocks)).toContain("hail from 80 institutes spread across 3 different countries and territories, which are distributed throughout North America, Europe and Asia");
    expect(figure?.kind === "figure" && figure.figure.chart?.type).toBe("world");
    expect(citationHistoryBlocks(input([pub], {}))).toEqual([]);
  });

  it("renders the world map with the citing countries shaded", () => {
    const { svg } = renderChartSvg({ type: "world", countries: [{ code: "US", count: 10 }, { code: "JP", count: 1 }] });

    expect(svg.startsWith("<svg")).toBe(true);
    expect((svg.match(/<path/g) ?? []).length).toBeGreaterThan(100);
  });

  it("adds the worked examples (narrative, times cited, checked excerpt) and puts them first", () => {
    const cite = (id: string, values: Record<string, string>) =>
      row({ id, criterionKey: "major_significance", tableKey: "citing_works", values: { pub_row_id: "p1", ...values }, evidenceItemIds: [`ev-${id}`] });
    const blocks = citedByOthersBlocks(
      input([
        pub,
        cite("plain", { commentary: "Researchers at a college mentioned my work" }),
        cite("star", {
          commentary: "Researchers at Harvard University used my method to map cell signals",
          featured: "yes",
          narrative: "A Harvard team adopted my imaging method to follow cell signals in living tissue.",
          times_cited: "4",
          sections: "Methods, Results",
          excerpt: "we followed the protocol of Persona et al.",
          excerpt_verification: "verified",
        }),
      ]),
    );
    const body = text(blocks);
    const table = blocks.find((block) => block.kind === "table");

    expect(body).toContain("Example 1: Researchers at Harvard University used my method to map cell signals");
    expect(body).toContain("A Harvard team adopted my imaging method to follow cell signals in living tissue. Their paper cites my work four times in its Methods and Results");
    expect(body).toContain("They write: “we followed the protocol of Persona et al.”");
    expect(table?.kind === "table" && table.table.rows[0]![1]![0]!.text).toBe("Researchers at Harvard University used my method to map cell signals");
  });

  it("writes the reviewer criteria of the journals reviewed for, with the rejection rate", () => {
    const blocks = reviewerCriteriaBlocks(
      input([
        row({ criterionKey: "judging", tableKey: "manuscript_reviews", values: { year: "2022", journal: "Cells", completion_pdf: "ev-rev1" } }),
        row({ criterionKey: "judging", tableKey: "manuscript_reviews", values: { year: "2023", journal: "Cells", completion_pdf: "ev-rev2" } }),
        row({ criterionKey: "records", tableKey: "journal_profiles", values: { journal: "Cells", journal_key: "cells", acceptance_rate: "30", acceptance_from_rejection: "yes", acceptance_evidence: "ev-rate" } }),
        row({
          criterionKey: "records",
          tableKey: "quotes",
          values: { subject_type: "journal", subject: "Cells", subject_key: "cells", kind: "reviewer_criteria", quote: "Reviewers must have made a significant contribution to the field", source_evidence: "ev-criteria", verification: "verified" },
        }),
      ]),
    );
    const body = text(blocks);

    expect(body).toContain("I reviewed 2 manuscripts submitted to Cells");
    expect(body).toContain("“Reviewers must have made a significant contribution to the field”");
    expect(body).toContain("Cells has a rejection rate of 70%");
    expect(body).toContain("it stands to reason that I must have made a significant contribution to the field");
  });

  it("adds the conferences that accept only original work", () => {
    const rows = [
      row({ criterionKey: "original_contributions", tableKey: "presentations", values: { year: "2023", conference: "Neuroscience 2023", abstract_title: "T", presentation_pdf: "ev-abs" } }),
      row({
        criterionKey: "records",
        tableKey: "quotes",
        values: { subject_type: "conference", subject: "Neuroscience 2023", subject_key: "neuroscience 2023", kind: "originality", quote: "Abstracts must describe original, unpublished work", source_evidence: "ev-call", verification: "verified" },
      }),
    ];
    const after = text(conferenceOriginalityBlocks(input(rows)));
    const alone = text(conferenceOriginalityBlocks(input(rows), false));

    expect(after).toContain("Likewise, the scientific conference where I presented my research accepts only original work");
    expect(after).toContain("I presented my work at Neuroscience 2023 (2023)");
    expect(after).toContain("“Abstracts must describe original, unpublished work”");
    expect(alone).toContain("The conferences where I presented my findings accept only original scientific work");
    expect(conferenceOriginalityBlocks(input([rows[0]!]))).toEqual([]);
  });
});

describe("results-only parts", () => {
  it("RCR, Semantic Scholar and citation history have nothing to fill in", () => {
    for (const id of ["rcr", "semantic_scholar", "citation_history"]) {
      const task = getTask("major_significance", id)!;

      expect(task.sources).toEqual([]);
      expect(task.inputIds ?? []).toEqual([]);
    }

    expect(getCriterion("major_significance")!.inputs.map((field) => field.id).filter((id) => /^(gs_|wos_|s2_|icite_)/.test(id))).toEqual([]);
  });

  it("counts conference quotations toward the originality part", () => {
    const task = getTask("original_contributions", "journals_original")!;
    const quote = row({ tableKey: "quotes", values: { subject_type: "conference", kind: "originality", verification: "verified" } });

    expect(partStatus(task, [], [quote]).label).toBe("✓ 1 quotation");
  });

  it("has no Perspective article or F1000Prime part", () => {
    expect(AGENT_TASKS.filter((task) => /perspective|f1000/i.test(task.id))).toEqual([]);
  });
});
