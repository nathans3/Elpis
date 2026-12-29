import { describe, expect, it } from "vitest";
import { completeAuthorAffiliations, countryFromIso } from "@/lib/pipeline/author-affiliations";
import { titleSimilarity, TITLE_MATCH_THRESHOLD } from "@/lib/pipeline/idconv";
import { isLiveRun, PIPELINE_LEASE_MS, settledStatus, emptyStatus } from "@/lib/pipeline/status";
import { extractInstitution } from "@/lib/pipeline/affiliation";
import { findIdentifiers, readTextWithRules } from "@/lib/documents/read";
import { attentionItems } from "@/lib/records/attention";
import { RECOMMENDATION_LETTERS_TABLE, REVIEWS_TABLE } from "@/lib/criteria/tables";
import { PROFILE_INPUTS } from "@/lib/criteria/registry";
import { normalizeUserRow } from "@/lib/pipeline/rows";
import type { PubmedArticle, PubmedAuthor } from "@/lib/pipeline/pubmed";
import { row } from "../helpers/factories";

// Fictional people and papers only.
const author = (position: number, lastName: string, foreName: string, affiliations: string[] = []): PubmedAuthor => ({
  position,
  lastName,
  foreName,
  initials: foreName.charAt(0),
  displayName: `${foreName} ${lastName}`,
  affiliations,
});

const article = (pmid: string, authors: PubmedAuthor[]): PubmedArticle =>
  ({ pmid, title: "T", journal: "J", years: ["2020"], issns: [], authors, grants: [], collectiveAuthorCount: 0, authorCount: authors.length }) as unknown as PubmedArticle;

describe("completing co-author affiliations PubMed leaves out", () => {
  it("fills authors without an affiliation from OpenAlex (institution and country)", async () => {
    const paper = article("11111111", [
      author(1, "Okafor", "Maya", ["Northbridge Institute of Biology, Boston, MA, USA"]),
      author(2, "Lindqvist", "Erik"),
      author(3, "Tanaka", "Jun"),
    ]);
    const urls: string[] = [];
    const filled = await completeAuthorAffiliations(new Map([[paper.pmid, paper]]), async (url) => {
      urls.push(url);

      if (url.includes("openalex")) {
        return {
          results: [
            {
              ids: { pmid: "https://pubmed.ncbi.nlm.nih.gov/11111111" },
              authorships: [
                { author: { display_name: "Maya Okafor" }, institutions: [{ display_name: "Northbridge Institute of Biology", country_code: "US" }] },
                { author: { display_name: "Erik Lindqvist" }, institutions: [{ display_name: "Karolinska Institutet", country_code: "SE" }] },
                { author: { display_name: "Jun Tanaka" }, institutions: [], raw_affiliation_strings: [] },
              ],
            },
          ],
        };
      }

      // Europe PMC: the third author's affiliation string.
      return {
        resultList: {
          result: [
            {
              authorList: {
                author: [
                  { lastName: "Okafor" },
                  { lastName: "Lindqvist" },
                  { lastName: "Tanaka", authorAffiliationDetailsList: { authorAffiliation: [{ affiliation: "Department of Medicine, Kyoto University, Kyoto, Japan" }] } },
                ],
              },
            },
          ],
        },
      };
    });

    expect(filled).toBe(2);
    expect(paper.authors[1]!.affiliations).toEqual(["Karolinska Institutet, Sweden"]);
    expect(paper.authors[2]!.affiliations).toEqual(["Department of Medicine, Kyoto University, Kyoto, Japan"]);
    // The first author already had PubMed's own affiliation: untouched.
    expect(paper.authors[0]!.affiliations).toEqual(["Northbridge Institute of Biology, Boston, MA, USA"]);
    expect(urls.some((url) => url.includes("europepmc"))).toBe(true);
  });

  it("never guesses: an author with a different surname is not matched", async () => {
    const paper = article("22222222", [author(1, "Okafor", "Maya")]);
    const filled = await completeAuthorAffiliations(new Map([[paper.pmid, paper]]), async () => ({
      results: [{ ids: { pmid: "22222222" }, authorships: [{ author: { display_name: "Someone Else" }, institutions: [{ display_name: "X University", country_code: "DE" }] }] }],
    }));

    expect(filled).toBe(0);
    expect(paper.authors[0]!.affiliations).toEqual([]);
  });

  it("maps ISO country codes to the table's country names", () => {
    expect(countryFromIso("US")).toBe("USA");
    expect(countryFromIso("GB")).toBe("UK");
    expect(countryFromIso("DE")).toBe("Germany");
    expect(countryFromIso("zz9")).toBe("");
  });

  it("names companies and organisations that have no university keyword", () => {
    expect(extractInstitution("Genentech Inc, South San Francisco, CA, USA")).toBe("Genentech Inc");
    expect(extractInstitution("Department of Oncology, Novartis Pharmaceuticals, Basel, Switzerland")).toBe("Novartis Pharmaceuticals");
  });

  it("types countries the way PubMed does when the user saves a row", () => {
    expect(normalizeUserRow("publication_authors", { affiliation: "X", country: "United States" }).country).toBe("USA");
  });
});

describe("finding a CV paper on PubMed by its title", () => {
  it("accepts only a close title match", () => {
    expect(titleSimilarity("Autophagy flux in cortical neurons.", "Autophagy flux in cortical neurons")).toBeGreaterThanOrEqual(TITLE_MATCH_THRESHOLD);
    expect(titleSimilarity("Autophagy flux in cortical neurons", "Autophagy flux in cortical neurons of aged mice after stroke")).toBeLessThan(TITLE_MATCH_THRESHOLD);
    expect(titleSimilarity("Lysosome repair", "Mitochondrial quality control")).toBe(0);
  });
});

describe("reading a CV offline", () => {
  it("picks up bare PMIDs in the publications list, but not DOI or page digits", () => {
    const cv = `Curriculum Vitae
Education
Publications
1. Okafor M. Autophagy. Cells. 2021;10:1-12. 33087458
2. Okafor M. Repair. doi:10.1080/15548627.2020.1797282
3. Okafor M. Mitophagy. PubMed ID: 32051327
Presentations`;

    expect(findIdentifiers(cv).pmids).toEqual(["33087458", "32051327"]);
  });

  it("reads a master's degree and its country when there is no doctorate", () => {
    const reading = readTextWithRules(
      `Maya Okafor\nCurriculum Vitae\nEducation\nM.Sc. in Molecular Biology, University of Lagos, Lagos, Nigeria, 2016\nPublications\nExperience\nResearch Associate, Northbridge Institute of Biology`,
      "cv",
    );

    expect(reading.fields.profile.degree).toBe("Master of Science");
    expect(reading.fields.profile.degree_country).toBe("Nigeria");
  });

  it("reads a review completion email", () => {
    const reading = readTextWithRules(
      `Dear Dr. Okafor,\nThank you for reviewing the manuscript "Lysosomal repair pathways in aging neurons" submitted to Journal of Cell Science.\nYour review was received on May 2, 2023.\nBest regards, Editorial Office`,
      "review_confirmation",
    );

    expect(reading.check.match).toBe("yes");
    expect(reading.fields.review.manuscript_title).toBe("Lysosomal repair pathways in aging neurons");
    expect(reading.fields.review.year).toBe("2023");
    expect(reading.fields.review.completed).toBe("yes");
  });
});

describe("recommendation letters and reviews are required", () => {
  it("needs at least one letter, with no checkbox to say there are none", () => {
    expect(RECOMMENDATION_LETTERS_TABLE.minRows).toBe(1);
    expect(PROFILE_INPUTS.some((field) => field.id === "has_recommendation_letters")).toBe(false);

    const items = attentionItems({ base: "/p", rows: [], inputs: {}, evidence: [], label: (key) => key });
    expect(items.some((item) => item.key === "letters")).toBe(true);

    const withLetter = attentionItems({
      base: "/p",
      rows: [row({ criterionKey: "records", tableKey: "recommendation_letters", values: { writer_name: "Dr. A" }, evidenceItemIds: ["ev-1"] })],
      inputs: {},
      evidence: [],
      label: (key) => key,
    });
    expect(withLetter.some((item) => item.key === "letters")).toBe(false);
  });

  it("asks for each review's completion PDF; the invitation is optional", () => {
    const completion = REVIEWS_TABLE.fields.find((field) => field.id === "completion_pdf");
    const invitation = REVIEWS_TABLE.fields.find((field) => field.id === "invitation_pdf");
    expect(completion).toMatchObject({ type: "evidence", required: true });
    expect(invitation).toMatchObject({ type: "evidence", required: false });

    const items = attentionItems({
      base: "/p",
      rows: [row({ tableKey: "manuscript_reviews", values: { year: "2023", journal: "J", manuscript_title: "T" } })],
      inputs: {},
      evidence: [],
      label: (key) => key,
    });
    expect(items.some((item) => item.key === "reviews-pdf")).toBe(true);
  });
});

describe("a run that was cut off never blocks the Run buttons", () => {
  it("holds the petition only while the lease is renewed", () => {
    const now = Date.parse("2026-11-16T10:00:00Z");
    const live = { ...emptyStatus("r1"), leaseUntil: new Date(now + 60_000).toISOString() };
    const stale = { ...emptyStatus("r2"), startedAt: new Date(now - PIPELINE_LEASE_MS - 1000).toISOString(), leaseUntil: new Date(now - 1000).toISOString() };

    expect(isLiveRun(live, now)).toBe(true);
    expect(isLiveRun(stale, now)).toBe(false);
    expect(settledStatus(live, now)!.state).toBe("processing");

    const settled = settledStatus(stale, now)!;
    expect(settled.state).toBe("failed");
    expect(Object.values(settled.steps).every((step) => step.state === "failed")).toBe(true);
    expect(settled.steps.pubmed.message).toMatch(/stopped before finishing/);
  });
});
