import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { cleanJournalTitle, journalDisplayName } from "@/lib/pipeline/journal-name";
import { parsePubmedXml } from "@/lib/pipeline/pubmed";
import { resolveCountry } from "@/lib/pipeline/country";
import { extractInstitution } from "@/lib/pipeline/affiliation";
import { agencyFullName } from "@/lib/pipeline/agencies";
import { findClientPosition, parseClientName } from "@/lib/pipeline/enrich";
import { planMetrics } from "@/lib/metrics/plan";
import { normalizeJournalName } from "@/lib/research/journals";
import type { PubmedArticle } from "@/lib/pipeline/pubmed";
import type { EvidenceRow } from "@/lib/types";

describe("journal names", () => {
  it("turns NLM catalog titles into the names a letter prints", () => {
    expect(cleanJournalTitle("The Journal of neuroscience : the official journal of the Society for Neuroscience")).toBe("Journal of Neuroscience");
    expect(cleanJournalTitle("Cell death & disease")).toBe("Cell Death & Disease");
    expect(cleanJournalTitle("PloS one")).toBe("PLoS One");
    expect(cleanJournalTitle("Cells (Basel, Switzerland)")).toBe("Cells");
    expect(cleanJournalTitle("eLife")).toBe("eLife");
    expect(cleanJournalTitle("BMC cancer")).toBe("BMC Cancer");
    expect(cleanJournalTitle("Frontiers in cell and developmental biology")).toBe("Frontiers in Cell and Developmental Biology");
  });

  it("reads the fixture's journal and gives one key for every spelling", () => {
    const xml = readFileSync("tests/fixtures/pubmed-32051327.xml", "utf8");
    const article = [...parsePubmedXml(xml).values()][0]!;

    expect(article.medlineTa).not.toBe("");
    expect(journalDisplayName(article)).not.toMatch(/ : |^The /);
    expect(normalizeJournalName("The Journal of neuroscience : the official journal")).toBe(normalizeJournalName("Journal of Neuroscience"));
  });
});

describe("countries", () => {
  it("understands dotted abbreviations", () => {
    expect(resolveCountry("Department of Biology, University of Oxford, Oxford, U.K.").country).toBe("UK");
    expect(resolveCountry("Harvard Medical School, Boston, MA, U.S.A.").country).toBe("USA");
    expect(resolveCountry("National Taiwan University, Taipei, R.O.C.").country).toBe("Taiwan");
    expect(resolveCountry("Peking University, Beijing, P.R. China").country).toBe("China");
  });

  it("fills a bare 'Korea' but asks the user to confirm it", () => {
    const result = resolveCountry("Seoul National University, Seoul, Korea");
    expect(result).toMatchObject({ country: "South Korea", confidence: "low" });
  });
});

describe("institutions", () => {
  it("names the university, not its school", () => {
    expect(extractInstitution("Emory University School of Medicine, Atlanta, GA, USA")).toBe("Emory University");
    expect(extractInstitution("Dept of Physics, Univ of Oxford, Oxford, UK")).toBe("University of Oxford");
    expect(extractInstitution("Department of Medicine, University of California, San Diego, La Jolla, CA, USA")).toBe(
      "University of California, San Diego",
    );
  });
});

describe("grant agencies", () => {
  it("spells out NLM agency codes", () => {
    expect(agencyFullName("NIGMS NIH HHS")).toBe("National Institute of General Medical Sciences (NIH)");
    expect(agencyFullName("NIH HHS")).toBe("National Institutes of Health");
    expect(agencyFullName("Wellcome Trust")).toBe("Wellcome Trust");
  });
});

describe("finding the petitioner among the authors", () => {
  const author = (position: number, foreName: string, lastName: string) => ({
    position,
    foreName,
    lastName,
    initials: foreName.charAt(0),
    displayName: `${foreName} ${lastName}`,
    affiliations: [],
  });
  const article = (authors: ReturnType<typeof author>[]) => ({ authors }) as unknown as PubmedArticle;

  it("handles compound surnames, reversed order and the user's own pick", () => {
    expect(findClientPosition(article([author(1, "A", "Lee"), author(2, "Maya", "Okafor-Bello")]), parseClientName("Dr. Maya Okafor Bello"))).toBe(2);
    expect(findClientPosition(article([author(1, "Okafor", "Maya")]), parseClientName("Maya Okafor"))).toBe(1);
    // "Mark" is clearly not Maya; the initials-only "M Okafor" is the closest name.
    expect(findClientPosition(article([author(1, "M", "Okafor"), author(2, "Mark", "Okafor")]), parseClientName("Maya Okafor"))).toBe(1);
    expect(findClientPosition(article([author(1, "M", "Okafor"), author(2, "Mark", "Okafor")]), parseClientName("Maya Okafor"), "1")).toBe(1);
  });
});

describe("citation metrics", () => {
  it("are only fetched for papers PubMed confirmed", () => {
    const pub = (id: string, pmid: string): EvidenceRow => ({
      id,
      petitionId: "p",
      criterionKey: "authorship",
      tableKey: "publications",
      rowIndex: 0,
      values: { pmid, year: "2020", journal: "Cells", title: "t" },
      evidenceItemIds: [],
    });
    const icite = new Map([
      ["111", { pmid: "111", rcr: 2.5, citations: 40 }],
      ["222", { pmid: "222", rcr: 9.9, citations: 900 }],
    ]);
    const plan = planMetrics({
      publications: [pub("a", "111"), pub("b", "222")],
      metricRows: [],
      nobelRows: [],
      icite: icite as never,
      s2: new Map(),
      today: "2026-11-10",
      confirmedPubIds: new Set(["a"]),
    });
    const byPub = new Map(plan.writes.map((write) => [write.values.pub_row_id, write.values]));

    expect(byPub.get("a")?.rcr).toBe("2.50");
    expect(byPub.get("b")?.rcr ?? "").toBe("");
  });
});

describe("Scimago lookup", () => {
  it("tries every ISSN and then the name before giving up", async () => {
    const { autoRankJournal } = await import("@/lib/pipeline/scimago");
    const asked: string[] = [];
    const result = await autoRankJournal({ name: "Cells", issns: ["20734409", "12345679"] }, async (url) => {
      asked.push(url);
      return { status: 200, body: "<html>no results</html>" };
    });

    expect(result.status).toBe("not_found");
    expect(asked).toHaveLength(3);
    expect(asked[0]).toContain("q=20734409&tip=iss");
    expect(asked[1]).toContain("q=12345679&tip=iss");
    expect(asked[2]).toContain("q=Cells");
  });

  it("reports a bot challenge as blocked instead of 'not found'", async () => {
    const { autoRankJournal, ScimagoBlockedError } = await import("@/lib/pipeline/scimago");

    await expect(
      autoRankJournal({ name: "Cells", issns: [] }, async () => ({ status: 403, body: "<title>Just a moment...</title>" })),
    ).rejects.toBeInstanceOf(ScimagoBlockedError);
  });
});

describe("OpenAlex citation summary", () => {
  it("counts distinct citing works, institutions, countries, fields and funders", async () => {
    const { fetchOpenAlexSummary, openAlexInputs, readOpenAlexSuggestions } = await import("@/lib/metrics/openalex");
    const citing = (id: string, inst: [string, string][], field: string, funder: string, year: number) => ({
      id: `https://openalex.org/${id}`,
      title: `Paper ${id}`,
      publication_year: year,
      doi: "",
      authorships: [{ institutions: inst.map(([display_name, country_code]) => ({ display_name, country_code })) }],
      primary_topic: { field: { display_name: field } },
      funders: [{ display_name: funder }],
      referenced_works: ["https://openalex.org/W1"],
    });
    const summary = await fetchOpenAlexSummary(["111", "222"], async (url) => {
      if (url.includes("filter=pmid")) {
        return { results: [{ id: "https://openalex.org/W1", ids: { pmid: "https://pubmed.ncbi.nlm.nih.gov/111" }, cited_by_count: 3 }] };
      }

      return url.includes("cursor=*")
        ? {
            meta: { next_cursor: null },
            results: [
              citing("A", [["Harvard University", "US"]], "Medicine", "NIH", 2023),
              citing("B", [["University of Tokyo", "JP"], ["Harvard University", "US"]], "Biology", "JSPS", 2024),
              citing("C", [["Karolinska Institutet", "SE"]], "Medicine", "NIH", 2022),
            ],
          }
        : { results: [] };
    });

    expect(summary).toMatchObject({ totalCitations: 3, citingWorks: 3, institutions: 3, countries: 3, fields: 2, funders: 2, matchedPmids: ["111"] });
    expect(summary.topInstitutions[0]).toBe("Harvard University");
    expect(readOpenAlexSuggestions(openAlexInputs(summary)).map((work) => work.title)).toEqual(["Paper B", "Paper A", "Paper C"]);
  });
});
