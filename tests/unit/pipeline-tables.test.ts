import { describe, expect, it } from "vitest";
import type { EvidenceRow } from "@/lib/types";
import { planPublicationEnrichment, parseClientName } from "@/lib/pipeline/enrich";
import type { PubmedArticle } from "@/lib/pipeline/pubmed";
import {
  collaboratorRows,
  fundingCountries,
  publicationIndex,
  rankingPercent,
  formatPercent,
  uniqueJournals,
  uniqueUsInstitutionRows,
  usCollaboratorRows,
} from "@/lib/pipeline/views";
import {
  chooseBestRanking,
  findInList,
  isChallengePage,
  parseJournalCategories,
  parseScimagoExport,
  type RankingCandidate,
} from "@/lib/pipeline/scimago";
import { applyCandidates, mergeCandidate } from "@/lib/pipeline/rankings";
import { normalizeUserRow } from "@/lib/pipeline/rows";
import { row } from "../helpers/factories";

function pub(id: string, index: number, values: Record<string, string>, evidence: string[] = []): EvidenceRow {
  return row({
    id,
    criterionKey: "authorship",
    tableKey: "publications",
    rowIndex: index,
    values,
    evidenceItemIds: evidence,
  });
}

function article(overrides: Partial<PubmedArticle> = {}): PubmedArticle {
  return {
    pmid: "12345678",
    title: "Lysosome regulated quiescence in intestinal stem cells",
    years: ["2021"],
    journalTitle: "eLife",
    isoAbbreviation: "Elife",
    medlineTa: "Elife",
    issns: ["2050084X"],
    collectiveAuthorCount: 0,
    authors: [
      {
        position: 1,
        lastName: "Chen",
        foreName: "Maya",
        initials: "M",
        displayName: "Maya Chen",
        affiliations: ["Department of Medicine, University of California San Diego, La Jolla, CA, USA."],
      },
      {
        position: 2,
        lastName: "Svensson",
        foreName: "Erik",
        initials: "E",
        displayName: "Erik Svensson",
        affiliations: ["Department of Neuroscience, Karolinska Institutet, Stockholm, Sweden."],
      },
      {
        position: 3,
        lastName: "Lee",
        foreName: "Ann",
        initials: "A",
        displayName: "Ann Lee",
        affiliations: ["Department of Biology, Stanford University, Stanford, CA 94305."],
      },
      {
        position: 4,
        lastName: "Park",
        foreName: "Jin",
        initials: "J",
        displayName: "Jin Park",
        affiliations: ["Department of Biology, Some Institute, Toronto, Ontario"],
      },
      {
        position: 5,
        lastName: "Ruiz",
        foreName: "Ana",
        initials: "A",
        displayName: "Ana Ruiz",
        affiliations: [],
      },
    ],
    grants: [
      { grantId: "R01 AI123456", acronym: "AI", agency: "NIAID NIH HHS", country: "United States" },
      { grantId: "R01 AI123456", acronym: "AI", agency: "NIAID NIH HHS", country: "United States" },
      { grantId: "", acronym: "", agency: "Wellcome Trust", country: "" },
    ],
    ...overrides,
  };
}

const pubA = pub("pub-a", 0, {
  pmid: "12345678",
  year: "2021",
  journal: "eLife",
  title: "Lysosome-regulated quiescence in intestinal stem cells",
}, ["ev-a"]);

function asRows(plan: ReturnType<typeof planPublicationEnrichment>, tableKey: string): EvidenceRow[] {
  return plan.writes
    .filter((write) => write.tableKey === tableKey)
    .map((write, index) =>
      row({
        id: write.rowId ?? `${tableKey}-${index}`,
        criterionKey: "authorship",
        tableKey,
        rowIndex: index,
        values: write.values,
      }),
    );
}

describe("PubMed enrichment plan", () => {
  it("fills only what PubMed states unambiguously and flags the rest", () => {
    const plan = planPublicationEnrichment({
      publications: [pubA],
      authorRows: [],
      grantRows: [],
      articles: new Map([["12345678", article()]]),
      clientName: "Dr. Maya Chen",
    });

    expect(plan.results[0]).toMatchObject({ status: "matched", authorRows: 5, grantRows: 2 });
    const authors = asRows(plan, "publication_authors");

    expect(authors.map((r) => [r.values.author, r.values.affiliation, r.values.country, r.values.needs_input])).toEqual([
      ["Maya Chen", "University of California San Diego", "USA", ""],
      ["Erik Svensson", "Karolinska Institutet", "Sweden", ""],
      ["Ann Lee", "Stanford University", "USA", ""],
      // Toronto names Canada only by city: kept, marked low confidence (internal).
      ["Jin Park", "Some Institute", "Canada", "country"],
      ["Ana Ruiz", "", "", "affiliation,country"],
    ]);
    expect(authors[0]!.values.is_client).toBe("yes");
    expect(authors[3]!.values.confidence).toBe("low");

    const grants = asRows(plan, "publication_grants");
    expect(grants.map((r) => [r.values.grant_no, r.values.agency, r.values.country, r.values.needs_input])).toEqual([
      ["R01 AI123456", "National Institute of Allergy and Infectious Diseases (NIH)", "USA", ""],
      ["", "Wellcome Trust", "", "country"],
    ]);
    expect(plan.issnsByJournal.elife).toEqual(["2050084X"]);
  });

  it("fills nothing when the PMID's title or year does not match", () => {
    const wrongTitle = planPublicationEnrichment({
      publications: [pubA],
      authorRows: [],
      grantRows: [],
      articles: new Map([["12345678", article({ title: "An unrelated paper about plant roots" })]]),
      clientName: "",
    });
    const wrongYear = planPublicationEnrichment({
      publications: [pubA],
      authorRows: [],
      grantRows: [],
      articles: new Map([["12345678", article({ years: ["2018"] })]]),
      clientName: "",
    });

    expect(wrongTitle.results[0]!.status).toBe("mismatch");
    expect(wrongTitle.writes).toEqual([]);
    expect(wrongYear.results[0]!.status).toBe("mismatch");
    expect(wrongYear.writes).toEqual([]);
  });

  it("reports missing, invalid and unknown PMIDs", () => {
    const plan = planPublicationEnrichment({
      publications: [
        pub("p1", 0, { year: "2020", journal: "J", title: "T" }),
        pub("p2", 1, { pmid: "abc", year: "2020", journal: "J", title: "T" }),
        pub("p3", 2, { pmid: "PMID: 999", year: "2020", journal: "J", title: "T" }),
      ],
      authorRows: [],
      grantRows: [],
      articles: new Map(),
      clientName: "",
    });

    expect(plan.results.map((r) => r.status)).toEqual(["no_pmid", "invalid_pmid", "not_found"]);
    expect(plan.results[2]!.pmid).toBe("999");
  });

  it("never touches user-edited rows and does not duplicate them on re-run", () => {
    const first = planPublicationEnrichment({
      publications: [pubA],
      authorRows: [],
      grantRows: [],
      articles: new Map([["12345678", article()]]),
      clientName: "",
    });
    const authors = asRows(first, "publication_authors");
    // The user fills in Jin Park's country.
    authors[3] = { ...authors[3]!, values: normalizeUserRow("publication_authors", { ...authors[3]!.values, country: "Canada" }) };

    const second = planPublicationEnrichment({
      publications: [pubA],
      authorRows: authors,
      grantRows: asRows(first, "publication_grants"),
      articles: new Map([["12345678", article()]]),
      clientName: "",
    });

    expect(second.writes).toEqual([]);
    expect(second.deletes).toEqual([]);
    expect(authors[3]!.values).toMatchObject({ source: "user", country: "Canada", needs_input: "" });
  });

  it("keeps existing rows when PubMed is unreachable, and removes orphans", () => {
    const existing = row({
      id: "auth-1",
      criterionKey: "authorship",
      tableKey: "publication_authors",
      values: { pub_row_id: "pub-a", source: "pubmed", slot: "1.0", author: "X" },
    });
    const orphan = row({
      id: "auth-2",
      criterionKey: "authorship",
      tableKey: "publication_authors",
      values: { pub_row_id: "deleted-pub", source: "user", author: "Y" },
    });
    const plan = planPublicationEnrichment({
      publications: [pubA],
      authorRows: [existing, orphan],
      grantRows: [],
      articles: null,
      clientName: "",
    });

    expect(plan.results[0]!.status).toBe("fetch_failed");
    expect(plan.deletes).toEqual(["auth-2"]);
    expect(plan.writes).toEqual([]);
  });

  it("marks the petitioner only when one author can be told apart", () => {
    expect(parseClientName("Dr. Maya Chen, PhD")).toEqual({ last: "chen", first: "m", tokens: ["maya", "chen"] });
    expect(parseClientName("The petitioner")).toBeNull();

    const twoChens = article({
      authors: [
        { position: 1, lastName: "Chen", foreName: "Maya", initials: "M", displayName: "Maya Chen", affiliations: [] },
        { position: 2, lastName: "Chen", foreName: "Ming", initials: "M", displayName: "Ming Chen", affiliations: [] },
      ],
    });
    const plan = planPublicationEnrichment({
      publications: [pubA],
      authorRows: [],
      grantRows: [],
      articles: new Map([["12345678", twoChens]]),
      clientName: "Maya Chen",
    });

    // Same initial, but the full first name tells Maya from Ming.
    const authorWrites = plan.writes.filter((write) => write.tableKey === "publication_authors");
    expect(authorWrites).toHaveLength(2);
    expect(authorWrites.map((write) => write.values.is_client)).toEqual(["yes", ""]);

    // Two authors written only as "M Chen": nobody is marked; the user picks.
    const tie = article({
      authors: [
        { position: 1, lastName: "Chen", foreName: "M", initials: "M", displayName: "M Chen", affiliations: [] },
        { position: 2, lastName: "Chen", foreName: "M", initials: "M", displayName: "M Chen", affiliations: [] },
      ],
    });
    const tiePlan = planPublicationEnrichment({
      publications: [pubA],
      authorRows: [],
      grantRows: [],
      articles: new Map([["12345678", tie]]),
      clientName: "Maya Chen",
    });
    expect(tiePlan.writes.filter((write) => write.tableKey === "publication_authors").every((write) => write.values.is_client === "")).toBe(true);
  });
});

describe("derived views (Tables 1-1, 1-2-1, 1-2-1-1, 1-3)", () => {
  const pubs = [
    pub("p1", 0, { year: "2020", journal: "Journal 1", title: "A" }),
    pub("p2", 1, { year: "2021", journal: "Journal 2", title: "B" }),
    pub("p3", 2, { year: "2022", journal: "journal 1", title: "C" }),
  ];
  const index = publicationIndex(pubs);
  const author = (id: string, pubId: string, position: number, values: Record<string, string>) =>
    row({
      id,
      criterionKey: "authorship",
      tableKey: "publication_authors",
      values: { pub_row_id: pubId, position: String(position), ...values },
    });
  const authors = [
    author("a3", "p2", 1, { author: "Author 1", affiliation: "University 4", country: "Japan" }),
    author("a1", "p1", 1, { author: "Author 1", affiliation: "University 1", country: "USA" }),
    author("a2", "p1", 2, { author: "Author 2", affiliation: "University 2", country: "Sweden" }),
    author("a4", "p1", 3, { author: "Author 3", affiliation: "University 1", country: "USA" }),
    author("a5", "p1", 4, { author: "Author 4", affiliation: "University 3", country: "USA" }),
    author("a6", "p2", 3, { author: "Author 3", affiliation: "University 5", country: "USA" }),
    author("a7", "p2", 4, { author: "Me", affiliation: "University 9", country: "USA", is_client: "yes" }),
    author("a8", "p2", 5, { author: "Author 5", affiliation: "university 5", country: "USA" }),
    author("a9", "p2", 6, { author: "Author 6", affiliation: "", country: "", needs_input: "affiliation,country" }),
  ];

  it("Table 1-1 de-duplicates journals in order of first appearance", () => {
    expect(uniqueJournals(pubs).map((j) => j.name)).toEqual(["Journal 1", "Journal 2"]);
  });

  it("Table 1-2 sorts by Pub No. then author order and excludes the petitioner", () => {
    expect(collaboratorRows(authors, index).map((r) => r.id)).toEqual([
      "a1", "a2", "a4", "a5", "a3", "a6", "a8", "a9",
    ]);
  });

  it("Table 1-2-1 keeps USA only; Table 1-2-1-1 keeps the first row per institution", () => {
    expect(usCollaboratorRows(authors, index).map((r) => r.id)).toEqual(["a1", "a4", "a5", "a6", "a8"]);
    expect(uniqueUsInstitutionRows(authors, index).map((r) => r.values.affiliation)).toEqual([
      "University 1",
      "University 3",
      "University 5",
    ]);
  });

  it("lists unique funding countries in order", () => {
    const grant = (id: string, pubId: string, country: string) =>
      row({ id, criterionKey: "authorship", tableKey: "publication_grants", values: { pub_row_id: pubId, agency: "A", country } });

    expect(
      fundingCountries([grant("g1", "p2", "Japan"), grant("g2", "p1", "USA"), grant("g3", "p1", "UK"), grant("g4", "p2", "USA"), grant("g5", "p1", "")], index),
    ).toEqual(["USA", "UK", "Japan"]);
  });

  it("computes ranking percentages only for valid numbers", () => {
    expect(rankingPercent(5, 200)).toBe(2.5);
    expect(rankingPercent(0, 10)).toBeNull();
    expect(rankingPercent(11, 10)).toBeNull();
    expect(formatPercent(2.5)).toBe("2.50");
    // Rounded up so a "top X%" claim never overstates: 33.333… -> 33.34.
    expect(formatPercent(100 / 3)).toBe("33.34");
    expect(formatPercent((56 / 7445) * 100)).toBe("0.76");
    expect(formatPercent(5)).toBe("5.00");
  });
});

const EXPORT = [
  'Rank;Sourceid;Title;Type;Issn;SJR;SJR Best Quartile;H index;Total Docs. (2024);Country;Region;Publisher;Coverage;Categories;Areas',
  '1;1;"Nature Reviews Immunology";journal;"14741741, 14741733";"20,1";Q1;400;100;United Kingdom;Western Europe;Nature;1999-2024;"Immunology (Q1); Immunology and Allergy (Q1)";"Immunology and Microbiology; Medicine"',
  '2;2;"Immunity";journal;"10747613";"12,0";Q1;350;200;United States;Northern America;Cell Press;1994-2024;"Immunology (Q1); Infectious Diseases (Q1)";"Immunology and Microbiology"',
  '3;3;"eLife";journal;"2050084X";"4,1";Q1;200;1500;United Kingdom;Western Europe;eLife;2012-2024;"Immunology (Q1); Neuroscience (miscellaneous) (Q1)";"Immunology and Microbiology"',
  '4;4;"Journal Four";journal;"12345678";"1,0";Q2;50;80;Japan;Asiatic Region;Pub;2000-2024;"Immunology (Q2)";"Immunology and Microbiology"',
].join("\n");

describe("Scimago ranking", () => {
  it("parses a category export: year, rank, total and the category itself", () => {
    const list = parseScimagoExport(EXPORT);

    expect(list.year).toBe("2024");
    expect(list.inferredCategory).toBe("Immunology");
    expect(list.warnings).toEqual([]);
    expect(findInList(list, { issns: ["2050-084X"], name: "eLife" })).toEqual({ rank: 3, total: 4, title: "eLife" });
    expect(findInList(list, { issns: ["9999-9999"], name: "eLife" })).toBeNull();
    expect(findInList(list, { issns: [], name: "The eLife" })).toEqual({ rank: 3, total: 4, title: "eLife" });
  });

  it("rejects files that are not Scimago exports and flags country-filtered lists", () => {
    expect(() => parseScimagoExport("a,b,c\n1,2,3")).toThrow("not_scimago_export");

    const header = EXPORT.split("\n")[0]!;
    const rows = Array.from({ length: 6 }, (_, i) =>
      `${i + 1};${i};"J${i}";journal;"1234567${i}";1;Q1;1;1;Japan;Asia;P;2000-2024;"Immunology (Q1)";"X"`,
    );
    expect(parseScimagoExport([header, ...rows].join("\n")).warnings).toContain("single_country");
  });

  const candidates: RankingCandidate[] = [
    { category: "Immunology", area: "Immunology and Microbiology", year: "2024", rank: 30, total: 200, method: "csv" },
    { category: "Cell Biology", area: "Biochemistry, Genetics and Molecular Biology", year: "2024", rank: 50, total: 280, method: "csv" },
    { category: "Medicine (miscellaneous)", area: "Medicine", year: "2024", rank: 20, total: 3000, method: "csv" },
    { category: "Immunology", area: "Immunology and Microbiology", year: "2023", rank: 1, total: 200, method: "csv" },
  ];

  it("picks the lowest percentage in the latest year", () => {
    expect(chooseBestRanking(candidates)?.category).toBe("Medicine (miscellaneous)");
  });

  it("restricts to the discipline when one is set and present", () => {
    expect(chooseBestRanking(candidates, "Biochemistry")?.category).toBe("Cell Biology");
    expect(chooseBestRanking(candidates, "Physics")?.category).toBe("Medicine (miscellaneous)");
  });

  it("detects bot-protection pages instead of parsing them", () => {
    expect(isChallengePage(403, "")).toBe(true);
    expect(isChallengePage(200, "<title>Just a moment...</title>")).toBe(true);
    expect(isChallengePage(200, "<html>ranking</html>")).toBe(false);
  });

  it("reads categories with their subject areas from a journal page", () => {
    const html = `<ul><li><a href="journalrank.php?area=2400">Immunology and Microbiology</a>
      <ul><li><a href="journalrank.php?category=2403&amp;area=2400">Immunology</a></li></ul></li>
      <li><a href="journalrank.php?area=2800">Neuroscience</a>
      <ul><li><a href="journalrank.php?category=2801">Neuroscience (miscellaneous)</a></li></ul></li></ul>`;

    expect(parseJournalCategories(html)).toEqual([
      { categoryId: "2403", category: "Immunology", area: "Immunology and Microbiology" },
      { categoryId: "2801", category: "Neuroscience (miscellaneous)", area: "Neuroscience" },
    ]);
  });

  it("requires the printed page before a ranking is filing-ready", () => {
    const base = { journal: "eLife", journal_key: "elife", issn: "2050-084X" };
    let list = mergeCandidate([], { category: "Immunology", year: "2024", rank: 3, total: 4, method: "csv" });
    const pending = applyCandidates(base, list, "");

    expect(pending.values).toMatchObject({ rank: "3", total: "4", status: "needs_printout" });
    expect(pending.evidenceItemIds).toEqual([]);

    list = list.map((c) => ({ ...c, evidenceItemId: "ev-pdf" }));
    const done = applyCandidates(base, list, "");
    expect(done.values.status).toBe("ok");
    expect(done.evidenceItemIds).toEqual(["ev-pdf"]);

    // Re-uploading the same numbers keeps the attached PDF; new numbers drop it.
    expect(mergeCandidate(list, { category: "Immunology", year: "2024", rank: 3, total: 4, method: "csv" })[0]!.evidenceItemId).toBe("ev-pdf");
    expect(mergeCandidate(list, { category: "Immunology", year: "2024", rank: 2, total: 4, method: "csv" })[0]!.evidenceItemId).toBeUndefined();
  });
});

describe("user row normalization", () => {
  it("normalizes PMIDs and takes ownership of derived rows", () => {
    expect(normalizeUserRow("publications", { pmid: " PMID: 33087458 " }).pmid).toBe("33087458");
    expect(
      normalizeUserRow("publication_grants", { agency: "NSF", country: "", source: "pubmed" }),
    ).toMatchObject({ source: "user", confidence: "user", needs_input: "country" });
  });
});
