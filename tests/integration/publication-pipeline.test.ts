import { describe, expect, it } from "vitest";
import type { DraftBlock, EvidenceItem, EvidenceRow } from "@/lib/types";
import { draftSection, draftTask } from "@/lib/drafting/engine";
import { resolveForPreview } from "@/lib/documents/assemble";
import { groupRowsByTable } from "@/lib/drafting/context";
import { getTask, listNavTasksFor } from "@/lib/agents/catalog";
import { getCriterion } from "@/lib/criteria/registry";
import { PUBLICATION_AUTHORS_TABLE } from "@/lib/criteria/tables";
import { assemblePetition } from "@/lib/documents/assemble";
import { planPublicationEnrichment } from "@/lib/pipeline/enrich";
import type { PubmedArticle } from "@/lib/pipeline/pubmed";
import { applyCandidates, mergeCandidate, RANKING_EVIDENCE_TAG } from "@/lib/pipeline/rankings";
import { POLICY_MANUAL_TAG } from "@/lib/drafting/publications";
import { evidence, row } from "../helpers/factories";

/**
 * Intake rows -> PubMed enrichment plan (mocked PubMed) -> ranking rows ->
 * drafts -> assembled petition. Verifies the fixed petition paragraphs, the
 * derived tables, grounding, and exhibit numbering end to end.
 */

const profile = { fullName: "Dr. Maya Chen", field: "immunology", employer: "UCSD", jobTitle: "Postdoc" };

const evPub1 = evidence({ id: "ev-pub1", orderIndex: 0, title: "Pub 1 PDF" });
const evPub2 = evidence({ id: "ev-pub2", orderIndex: 1, title: "Pub 2 PDF" });
const evRank = evidence({
  id: "ev-rank",
  orderIndex: 2,
  title: "Scimago ranking: eLife",
  criterionKeys: [RANKING_EVIDENCE_TAG],
});
const evManual = evidence({
  id: "ev-manual",
  orderIndex: 3,
  title: "USCIS Policy Manual",
  criterionKeys: ["original_contributions", POLICY_MANUAL_TAG],
});

const publications: EvidenceRow[] = [
  row({
    id: "pub-1",
    criterionKey: "authorship",
    tableKey: "publications",
    rowIndex: 0,
    values: { pmid: "11111111", year: "2021", journal: "eLife", title: "Lysosome regulated quiescence in intestinal stem cells" },
    evidenceItemIds: ["ev-pub1"],
  }),
  row({
    id: "pub-2",
    criterionKey: "authorship",
    tableKey: "publications",
    rowIndex: 1,
    values: { pmid: "22222222", year: "2022", journal: "Cell Reports", title: "Mitochondrial fission regulates aging in muscle stem cells" },
    evidenceItemIds: ["ev-pub2"],
  }),
  row({
    id: "pub-3",
    criterionKey: "authorship",
    tableKey: "publications",
    rowIndex: 2,
    values: { year: "2023", journal: "elife", title: "A third paper" },
  }),
];

function author(position: number, name: string, affiliation: string) {
  const [foreName, lastName] = name.split(" ") as [string, string];

  return { position, lastName, foreName, initials: foreName[0]!, displayName: name, affiliations: [affiliation] };
}

const articles = new Map<string, PubmedArticle>([
  [
    "11111111",
    {
      pmid: "11111111",
      title: "Lysosome-regulated quiescence in intestinal stem cells.",
      years: ["2021"],
      journalTitle: "eLife",
      isoAbbreviation: "Elife",
    medlineTa: "Elife",
      issns: ["2050084X"],
      collectiveAuthorCount: 0,
      authors: [
        author(1, "Maya Chen", "University of California San Diego, La Jolla, CA, USA"),
        author(2, "Erik Svensson", "Karolinska Institutet, Stockholm, Sweden"),
        author(3, "Ann Lee", "Stanford University, Stanford, CA 94305"),
      ],
      grants: [{ grantId: "R01 AI1", acronym: "AI", agency: "NIAID NIH HHS", country: "United States" }],
    },
  ],
  [
    "22222222",
    {
      pmid: "22222222",
      title: "Mitochondrial fission regulates aging in muscle stem cells",
      years: ["2022"],
      journalTitle: "Cell reports",
      isoAbbreviation: "Cell Rep",
      medlineTa: "Cell Rep",
      issns: ["22111247"],
      collectiveAuthorCount: 0,
      authors: [
        author(1, "Maya Chen", "University of California San Diego, La Jolla, CA, USA"),
        author(2, "Kenji Sato", "University of Tokyo, Tokyo, Japan"),
        author(3, "Ben Ford", "Harvard Medical School, Boston, MA, USA"),
        author(4, "Ann Lee", "Stanford University, Stanford, CA 94305"),
      ],
      grants: [
        { grantId: "JP123", acronym: "", agency: "Japan Society for the Promotion of Science", country: "Japan" },
      ],
    },
  ],
]);

function materialize(): EvidenceRow[] {
  const plan = planPublicationEnrichment({
    publications,
    authorRows: [],
    grantRows: [],
    articles,
    clientName: profile.fullName,
  });

  const derived = plan.writes.map((write, index) =>
    row({
      id: `${write.tableKey}-${index}`,
      criterionKey: "authorship",
      tableKey: write.tableKey,
      rowIndex: index,
      values: write.values,
    }),
  );

  const ranking = applyCandidates(
    { journal: "eLife", journal_key: "elife", issn: "2050-084X", source: "pipeline" },
    mergeCandidate([], {
      category: "Immunology",
      year: "2024",
      rank: 12,
      total: 240,
      method: "csv",
      evidenceItemId: "ev-rank",
    }),
    "",
  );
  const pending = applyCandidates(
    { journal: "Cell Reports", journal_key: "cell reports", issn: "2211-1247", source: "pipeline" },
    [],
    "",
    { status: "blocked", note: "Scimago asked for a human verification." },
  );

  return [
    ...publications,
    ...derived,
    row({ id: "rank-1", criterionKey: "authorship", tableKey: "journal_rankings", rowIndex: 0, ...ranking }),
    row({ id: "rank-2", criterionKey: "authorship", tableKey: "journal_rankings", rowIndex: 1, ...pending }),
  ];
}

function text(blocks: DraftBlock[]): string {
  return blocks
    .map((block) => {
      if (block.kind === "heading") {
        return block.text;
      }

      if (block.kind === "table") {
        return [
          block.table.caption ?? "",
          ...block.table.rows.map((cells) => cells.map((cell) => cell.map((run) => run.text).join("")).join(" | ")),
        ].join("\n");
      }

      if (block.kind === "bullets") {
        return block.items.map((item) => item.map((run) => run.text).join("")).join("\n");
      }

      if (block.kind === "figure") {
        return block.figure.caption;
      }

      return block.runs.map((run) => run.text).join("");
    })
    .join("\n");
}

describe("publication pipeline -> petition", () => {
  const allRows = materialize();
  const evidenceList: EvidenceItem[] = [evPub1, evPub2, evRank, evManual];
  const input = (criterionKey: string) => ({
    criterionKey,
    profile,
    inputs: {},
    rowsByTable: groupRowsByTable(allRows),
    evidence: evidenceList,
  });

  it("Table 1 / 1-1 and the authorship paragraph", () => {
    const draft = draftSection(input("authorship"));
    const body = text(resolveForPreview(draft.blocks, evidenceList));

    expect(body).toContain("Table 1: List of journals where I published my original research findings");
    // Plain numbers in the No. and PMID columns, as in the reference letter.
    expect(body).toContain("1 | 11111111 | 2021 | eLife");
    expect(body).toContain("3 | \u2014 | 2023 | elife");
    // The unique journals are counted, not listed.
    expect(body).not.toContain("List of unique journals");
    expect(body).toContain("I have published 3 original scientific articles in 2 journals");
    expect(body).toContain(
      "Table 1 summarizes the evidence of my authorship of scholarly articles in scientific journals. I have published 3 original scientific articles in 2 journals. Therefore, I satisfy the clause, \u201c[e]vidence of my authorship of scholarly articles\u201d.",
    );
    expect(draft.warnings.filter((w) => w.level === "critical")).toEqual([]);
  });

  it("section I prints the employment sentence and the U.S. collaboration sentence only", () => {
    const draft = draftSection(input("continued_work"));
    const body = text(resolveForPreview(draft.blocks, evidenceList));

    expect(body).toContain("Employment Letter");
    expect(body).toContain("Personal statement");
    expect(body).toContain(
      "I am passionate about advancing the field of immunology through my research in the United States, and I affirm that I\u2019ll continue to work in my area of expertise. My commitment to continue my research in the United States is evident from the establishment of strong collaborations with researchers from many research institutes across the United States. For example, I have established a strong collaboration with researchers from Stanford University [Exhibits 1, 2], Harvard Medical School [Exhibit 2], to name a few. Therefore, I affirm that I\u2019ll continue to work in my claimed area of expertise.",
    );
    // Working tables stay out of the petition.
    expect(body).not.toContain("collaborators");
    expect(body).not.toContain("| Maya Chen |");
    expect(draft.warnings.filter((w) => w.code === "needs_input")).toEqual([]);
  });

  it("Continuing work is one page written from the documents; the collaborator table stays internal", () => {
    const task = getTask("continued_work", "continued_work_section")!;
    const body = text(resolveForPreview(draftTask(task, input("continued_work")).blocks, evidenceList));

    // Both sections, from the stored co-author affiliations, with no table for the user.
    expect(body).toContain("Employment Letter");
    expect(body).toContain("Personal statement");
    expect(body).toContain("Stanford University [Exhibits 1, 2]");
    expect(body).not.toContain("Working table");
    expect(getCriterion("continued_work")!.inputs).toEqual([]);
    expect(listNavTasksFor("continued_work")).toEqual([]);
    expect(PUBLICATION_AUTHORS_TABLE.internal).toBe(true);
  });

  it("Table 1-3 and the Policy Manual paragraph pass grounding", () => {
    const task = getTask("original_contributions", "funding_agencies")!;
    const draft = draftTask(task, input("original_contributions"));
    const body = text(draft.blocks);

    expect(body).toContain("Working table 1-3: List of funding agencies that funded my research projects");
    expect(body).toContain("2 | 22222222 | JP123 | Japan Society for the Promotion of Science | Japan");
    expect(body).toContain(
      "The USCIS Policy Manual reads, \u201cEvidence that the person\u2019s work was funded [emphasis added], patented, or published [emphasis added], while potentially demonstrating the work\u2019s originality [emphasis added], will not necessarily establish, on its own, that the work is of major significance to the field.\u201d [",
    );
    expect(body).toContain("My research projects are funded by multiple government agencies across the USA and Japan.");
    expect(body).toContain(
      "The fact that multiple government agencies across the USA and Japan have supported my work highlights not only the global relevance of my research",
    );
    expect(draft.warnings.filter((w) => w.level === "critical")).toEqual([]);

    // The petition section prints the paragraph without the working table.
    const section = text(draftSection(input("original_contributions")).blocks);
    expect(section).toContain("My research projects are funded by multiple government agencies");
    expect(section).not.toContain("Working table");
  });

  it("uses singular wording for a single funder in a single country", () => {
    const single = allRows.filter(
      (entry) => !(entry.tableKey === "publication_grants" && entry.values.pub_row_id === "pub-2"),
    );
    const task = getTask("original_contributions", "funding_agencies")!;
    const body = text(
      draftTask(task, { ...input("original_contributions"), rowsByTable: groupRowsByTable(single) }).blocks,
    );

    expect(body).toContain("My research projects are funded by a government agency in the USA.");
    expect(body).toContain(
      "The fact that a government agency in the USA has supported my work highlights not only the relevance of my research",
    );
  });

  it("journal rankings: complete rows are argued, incomplete rows are flagged", () => {
    const task = getTask("top_of_field", "ranking_journals")!;
    const draft = draftTask(task, input("top_of_field"));
    const body = text(draft.blocks);

    expect(body).toContain("eLife | Immunology | 2024 | 12/240 | 5.00 |");
    expect(body).toContain(
      "In terms of percentage, this top-ranking journal belongs to the top 5.00% of journals in its Scimago subject category.",
    );
    // An incomplete ranking is left out of the table and flagged.
    expect(body).not.toContain("Cell Reports |");
    expect(draft.warnings.some((w) => w.code === "needs_input")).toBe(true);
    expect(body).not.toContain("candidates");
  });

  it("assembles with every citation resolved to an exhibit number", () => {
    const drafts = ["authorship", "continued_work", "original_contributions", "top_of_field"].map((key) =>
      draftSection(input(key)),
    );
    const petition = assemblePetition({ title: "Petition", applicant: profile, drafts, evidence: evidenceList });
    const all = petition.sections.map((section) => text(section.blocks)).join("\n");

    // Every citation resolves, and exhibits are numbered by first citation.
    expect(petition.unresolvedCitationCount).toBe(0);
    expect(all).toContain("Exhibit 1");
    const numberOf = (id: string) => petition.exhibitIndex.find((e) => e.evidenceItemId === id)?.number;
    const firstCitedOrder = petition.exhibitIndex.map((e) => e.number);
    expect(firstCitedOrder).toEqual(firstCitedOrder.map((_, i) => i + 1));
    expect(all).toMatch(new RegExp(`eLife \\| Immunology \\| 2024 \\| 12/240 \\| 5\\.00 \\| Exhibit ${numberOf(evRank.id)}`));
  });
});
