import { afterEach, describe, expect, it, vi } from "vitest";
import { findIdentifiers, findOfficerId, readTextWithRules } from "@/lib/documents/read";
import { docCheckMessage, expectedKindFor, readDocChecks } from "@/lib/documents/kinds";
import { matchClient, parseClientName } from "@/lib/pipeline/enrich";
import { AUTHOR_ROLE_OPTIONS, authorRole, authorRoleAdjective, authorRoleLabel } from "@/lib/pipeline/author-role";
import { intakeFinished, readIntakeState, writeIntakeState } from "@/lib/records/intake-state";
import { petitionerInstitutions, petitionerName } from "@/lib/records/petitioner";
import { resolveApplicantRecord } from "@/lib/records/profile";
import { buildAcknowledgements } from "@/lib/drafting/templates/front";
import { attentionItems } from "@/lib/records/attention";
import type { PubmedArticle, PubmedAuthor } from "@/lib/pipeline/pubmed";
import type { EvidenceRow } from "@/lib/types";

// Fictional documents (no real person).
const EMPLOYMENT = `Northbridge Institute of Biology
Human Resources Department
March 3, 2025
To whom it may concern,
This is to certify that Dr. Maya Okafor is employed full-time in the position of Staff Scientist since May 2021.
Her annual base salary is $98,000. Start date: May 1, 2021.
Sincerely,
Jordan Hale
Director of Human Resources`;

const CV = `Maya Okafor, Ph.D.
12 Lantern Way, Brookfield, MA 02110
maya.okafor@example.org  +1 617 555 0101
Curriculum Vitae
Education
Ph.D. in Cell Biology, University of Northbridge, 2019
Professional experience
Staff Scientist, Northbridge Institute of Biology
Publications
1. Okafor M, et al. Autophagy flux in neurons. Cells. 2021. PMID: 33087458
2. Okafor M, Lee J. Lysosome repair. doi:10.1080/15548627.2020.1797282
3. Okafor M. Mitophagy. PMCID: PMC7654321
Presentations
Awards`;

const DECISION = `U.S. Citizenship and Immigration Services
Form I-140, Immigrant Petition for Alien Worker
Receipt Number: LIN2190012345
June 14, 2023
DECISION
The petition is denied.
The petitioner has met the criterion at 8 C.F.R. 204.5(h)(3)(iv).
Sincerely,
Director, Nebraska Service Center
Officer: XM0101`;

const LETTER = `Department of Pathology, Riverside University
To whom it may concern,
I am writing in strong support of the petition of Dr. Maya Okafor. I have known her work for five years and recommend her without reservation.
Sincerely,
Elena Brandt
Professor of Pathology
Riverside University`;

describe("reading uploaded documents (offline rules)", () => {
  it("recognises the right document", () => {
    const reading = readTextWithRules(EMPLOYMENT, "employment_letter");
    expect(reading.check.match).toBe("yes");
    expect(docCheckMessage(reading.check)).toBe("Looks like an employment letter.");
  });

  it("says when an upload is a different kind of document", () => {
    const reading = readTextWithRules(CV, "employment_letter");
    expect(reading.check.match).toBe("no");
    expect(reading.check.kind).toBe("cv");
    expect(docCheckMessage(reading.check)).toBe("This looks like a CV, not an employment letter.");
  });

  it("is honest about scans it cannot read", () => {
    const reading = readTextWithRules("   \n  ", "degree_certificate");
    expect(reading.check.match).toBe("unsure");
    expect(reading.check.reason).toMatch(/scan/);
  });

  it("reads a CV: name, contact, degree and identifiers", () => {
    const reading = readTextWithRules(CV, "cv");
    expect(reading.check.match).toBe("yes");
    expect(reading.fields.profile.full_name).toBe("Maya Okafor");
    expect(reading.fields.profile.email).toBe("maya.okafor@example.org");
    expect(reading.fields.profile.degree).toBe("Doctor of Philosophy");
    expect(reading.fields.pmids).toEqual(["33087458"]);
    expect(reading.fields.dois).toEqual(["10.1080/15548627.2020.1797282"]);
    expect(reading.fields.pmcids).toEqual(["PMC7654321"]);
  });

  it("reads a USCIS decision: officer, receipt, date, outcome", () => {
    const reading = readTextWithRules(DECISION, "uscis_decision");
    expect(reading.check.match).toBe("yes");
    expect(reading.fields.decision).toMatchObject({
      officer_id: "XM0101",
      receipt_number: "LIN2190012345",
      decision_date: "2023-06-14",
      outcome: "denied",
      form: "I-140",
    });
  });

  it("reads who wrote a recommendation letter", () => {
    const reading = readTextWithRules(LETTER, "recommendation_letter");
    expect(reading.check.match).toBe("yes");
    expect(reading.fields.writer).toEqual({ name: "Elena Brandt", title: "Professor of Pathology", institution: "Riverside University" });
  });

  it("finds identifiers and officer IDs in loose text", () => {
    expect(findIdentifiers("PMID 12345678; PMID:23456789").pmids).toEqual(["12345678", "23456789"]);
    expect(findOfficerId("…\nadjudicated by officer YB0042\n")).toBe("YB0042");
  });

  it("maps upload slots to the document they expect", () => {
    expect(expectedKindFor("records:employment_letter")).toBe("employment_letter");
    expect(expectedKindFor("manuscript_reviews")).toBe("review_confirmation");
    expect(expectedKindFor("records")).toBeNull();
    expect(readDocChecks({ a: "{bad", b: JSON.stringify({ kind: "cv", match: "no" }) })).toHaveProperty("b");
  });
});

const author = (position: number, foreName: string, lastName: string, extra: Partial<PubmedAuthor> = {}): PubmedAuthor => ({
  position,
  lastName,
  foreName,
  initials: foreName.charAt(0),
  displayName: `${foreName} ${lastName}`,
  affiliations: [],
  ...extra,
});

const article = (authors: PubmedAuthor[]): PubmedArticle => ({
  pmid: "1",
  title: "T",
  years: ["2021"],
  journalTitle: "Cells",
  isoAbbreviation: "Cells",
  medlineTa: "Cells",
  issns: [],
  authors,
  collectiveAuthorCount: 0,
  authorCount: authors.length,
  grants: [],
});

describe("finding the petitioner among the authors", () => {
  const me = parseClientName("Dr. Maya Okafor, PhD");

  it("is sure when one author matches", () => {
    const match = matchClient(article([author(1, "Jun", "Lee"), author(2, "Maya", "Okafor")]), me);
    expect(match).toMatchObject({ position: 2, confidence: "high" });
  });

  it("tells apart two authors with the same initial by full first name or institution", () => {
    const byName = matchClient(article([author(1, "Mark", "Okafor"), author(3, "Maya", "Okafor")]), me);
    expect(byName).toMatchObject({ position: 3, confidence: "high" });

    const byPlace = matchClient(
      article([
        author(1, "M", "Okafor", { affiliations: ["Dept of Physics, Lagos State University, Nigeria"] }),
        author(4, "M", "Okafor", { affiliations: ["Northbridge Institute of Biology, Boston, MA, USA"] }),
      ]),
      me,
      ["Northbridge Institute of Biology"],
    );
    expect(byPlace).toMatchObject({ position: 4, confidence: "high" });
  });

  it("fills in the closest name: initials, either name order, compound and misspelt surnames", () => {
    const initials = (name: string, initials: string, lastName: string) =>
      ({ position: 0, lastName, foreName: name, initials, displayName: `${name || initials} ${lastName}`, affiliations: [] }) as unknown as ReturnType<typeof author>;
    const at = (position: number, value: ReturnType<typeof author>) => ({ ...value, position });

    // Initials-only record ("Okafor MA") for "Maya Adaeze Okafor".
    expect(matchClient(article([author(1, "Jun", "Lee"), at(2, initials("", "MA", "Okafor"))]), parseClientName("Maya Adaeze Okafor"))).toMatchObject({ position: 2, confidence: "high" });
    // Typed family name first.
    expect(matchClient(article([author(1, "Jun", "Lee"), author(2, "Maya", "Okafor")]), parseClientName("Okafor Maya"))).toMatchObject({ position: 2, confidence: "high" });
    // "Okafor, Maya" (comma form).
    expect(matchClient(article([author(1, "Jun", "Lee"), author(2, "Maya", "Okafor")]), parseClientName("Okafor, Maya"))).toMatchObject({ position: 2, confidence: "high" });
    // Compound surname on the paper, one part typed.
    expect(matchClient(article([author(1, "Jun", "Lee"), author(3, "Maya", "Okafor-Bello")]), me).position).toBe(3);
    // A misspelt / transliterated surname is still the closest: filled in, marked to check.
    expect(matchClient(article([author(1, "Jun", "Lee"), author(2, "Maya", "Okafur")]), me)).toMatchObject({ position: 2, confidence: "low" });
    // Typed initials only against a spelled-out name on the paper.
    expect(matchClient(article([author(1, "Jun", "Lee"), author(2, "Maya", "Okafor")]), parseClientName("M. Okafor"))).toMatchObject({ position: 2, confidence: "high" });
    // Accents do not matter.
    expect(matchClient(article([author(1, "José", "García")]), parseClientName("Jose Garcia"))).toMatchObject({ position: 1, confidence: "high" });
    // Surnames that look like degrees ("Ma", "Ms") are kept.
    expect(parseClientName("Li Ma")).toEqual({ last: "ma", first: "l", tokens: ["li", "ma"] });
    expect(matchClient(article([author(1, "Jun", "Lee"), author(2, "Li", "Ma")]), parseClientName("Li Ma"))).toMatchObject({ position: 2, confidence: "high" });
    expect(parseClientName("Maya Okafor, MD, PhD")).toEqual({ last: "okafor", first: "m", tokens: ["maya", "okafor"] });
  });

  it("fills in the closest author when it cannot tell, flagged for checking", () => {
    const tie = matchClient(article([author(1, "M", "Okafor"), author(2, "M", "Okafor")]), me);
    expect(tie.confidence).toBe("low");
    expect(tie.position).toBe(1);
    expect(tie.candidates).toEqual([1, 2]);

    // Surname spelled differently (transliteration), and given name differs.
    expect(matchClient(article([author(1, "Jun", "Lee"), author(2, "Reza", "Muhammadi")]), parseClientName("Reza Mohammadi"))).toMatchObject({ position: 2 });
    // Several surname-only matches: the best is offered.
    expect(matchClient(article([author(1, "B", "Okafor"), author(2, "C", "Okafor")]), me)).toMatchObject({ position: 1, confidence: "low" });
    // Hyphenated given names match their joined spelling.
    expect(matchClient(article([author(1, "Peng", "Zhou"), author(2, "Zheng-Li", "Shi")]), parseClientName("Dr. Zhengli Shi"))).toMatchObject({ position: 2, confidence: "high" });
    // A single word is read as the surname.
    expect(matchClient(article([author(1, "Jun", "Lee"), author(2, "Maya", "Okafor")]), parseClientName("Okafor"))).toMatchObject({ position: 2, confidence: "low" });

    const none = matchClient(article([author(1, "Jun", "Lee")]), me);
    expect(none).toMatchObject({ position: null, confidence: "none" });
    expect(matchClient(article([author(1, "Jun", "Lee")]), parseClientName("")).confidence).toBe("none");
  });
});

describe("authorship role", () => {
  const list = (count: number, equal: number[] = []) =>
    Array.from({ length: count }, (_, index) => ({ position: index + 1, equalContrib: equal.includes(index + 1) }));

  it("names first, second, co-author (with the exact place) and last authors; never 'middle'", () => {
    expect(authorRole(1, list(5))).toBe("first");
    expect(authorRole(2, list(5))).toBe("second");
    expect(authorRole(3, list(5))).toBe("co_author");
    expect(authorRole(5, list(5))).toBe("last");
    expect(authorRole(1, list(1))).toBe("sole");
    expect(authorRoleLabel("co_author", 4, 9)).toBe("Co-author: 4th of 9");
    expect(authorRoleLabel("first", 1, 7)).toBe("First author (1 of 7)");
    expect(authorRoleLabel("last", 9, 9)).toBe("Last (senior) author (9 of 9)");
    expect(authorRoleLabel("sole", 1, 1)).toBe("Sole author");
    // Saved before "middle" was retired.
    expect(authorRoleLabel("middle", 3, 5)).toBe("Co-author: 3rd of 5");
    expect(authorRoleAdjective("co_author", 4)).toBe("fourth-author");
    expect(authorRoleAdjective("middle", 12)).toBe("twelfth-author");
    expect(AUTHOR_ROLE_OPTIONS.map((option) => option.label).join(" ")).not.toMatch(/middle/i);
  });

  it("reads co-first and co-last authors from equal contribution", () => {
    expect(authorRole(2, list(6, [1, 2]))).toBe("co_first");
    expect(authorRole(1, list(6, [1, 2]))).toBe("co_first");
    expect(authorRole(5, list(6, [5, 6]))).toBe("co_last");
    expect(authorRole(3, list(6, [1, 2]))).toBe("co_author");
    expect(authorRoleAdjective("co_first")).toBe("co-first-author");
    expect(authorRoleAdjective("last")).toBe("senior-author");
  });

  it("counts group authors in the total", () => {
    expect(authorRole(4, list(3), 5)).toBe("co_author");
    expect(authorRole(5, list(3), 5)).toBe("last");
  });
});

describe("setup progress", () => {
  it("keeps the step, typed PMIDs and CV findings", () => {
    const state = readIntakeState(undefined);
    expect(state.step).toBe("profile");

    const saved = writeIntakeState({ ...state, step: "publications", stage: "review", pendingPmids: "123\n456", cvPmids: ["123"], cvInstitutions: ["Northbridge"] });
    const back = readIntakeState(saved);
    expect(back).toMatchObject({ step: "publications", stage: "review", pendingPmids: "123\n456", cvPmids: ["123"] });
    expect(petitionerInstitutions({ intake: saved, records: { employer: "Acme Lab" } })).toEqual(["Acme Lab", "Northbridge"]);
  });

  it("knows when setup is finished (older petitions count once they have rows)", () => {
    expect(intakeFinished(undefined, 0)).toBe(false);
    expect(intakeFinished(undefined, 4)).toBe(true);
    expect(intakeFinished({ step: "presentations" }, 4)).toBe(false);
    expect(intakeFinished({ step: "presentations", completed_at: "2026-01-01" }, 4)).toBe(true);
  });

  it("uses the name from About you to find the petitioner", () => {
    expect(petitionerName({ records: { full_name: "Maya Okafor" }, continued_work: { full_name: "Old" } }, "Account")).toBe("Maya Okafor");
    expect(petitionerName({}, "Account Name")).toBe("Account Name");
  });

  it("caps long CV lists so they can be stored", () => {
    const many = Array.from({ length: 400 }, (_, i) => ({ year: "2020", conference: `Meeting ${i}`, venue: "City", abstract_title: "A".repeat(80), presentation_type: "poster" }));
    const saved = writeIntakeState({ ...readIntakeState(undefined), cvPresentations: many });
    expect(saved.cv_presentations!.length).toBeLessThanOrEqual(7800);
    expect(readIntakeState(saved).cvPresentations.length).toBeGreaterThan(10);
  });
});

describe("letters and previous decisions in the cover letter", () => {
  it("thanks every officer and cites the recommendation letters", () => {
    const record = resolveApplicantRecord({
      records: {
        field_of_expertise: "cell biology",
        prior_decisions: "d1,d2",
        prior_officer_ids: "XM0101,YB0042",
        prior_decision: "d1",
        prior_officer_id: "XM0101",
        recommendation_letters: "l1,l2",
      },
    });
    const [paragraph] = buildAcknowledgements(record);
    const text = paragraph!.kind === "paragraph" ? paragraph!.runs.map((run) => ("text" in run ? run.text : "")).join("") : "";
    const cited = paragraph!.kind === "paragraph" ? paragraph!.runs.flatMap((run) => run.exhibitRef ?? []) : [];

    expect(text).toContain("immigration officers XM0101 and YB0042");
    expect(text).toContain("previous applications");
    expect(text).toContain("provided recommendation letters");
    expect(cited).toEqual(["l1", "l2"]);
  });

  it("still reads a single legacy decision", () => {
    const record = resolveApplicantRecord({ records: { prior_decision: "d1", prior_officer_id: "XM0101" } });
    expect(record.priorDecisionIds).toEqual(["d1"]);
    expect(record.priorOfficerIds).toEqual(["XM0101"]);
  });
});

describe("needs your attention", () => {
  const row = (tableKey: string, values: Record<string, string>, evidenceItemIds: string[] = []): EvidenceRow => ({
    id: `${tableKey}-${Math.random()}`,
    petitionId: "p",
    criterionKey: "authorship",
    tableKey,
    rowIndex: 0,
    values,
    evidenceItemIds,
  });

  it("turns open work into plain instructions with links", () => {
    const items = attentionItems({
      base: "/petitions/p",
      rows: [row("publications", { year: "2021", journal: "Cells", title: "T" })],
      inputs: {
        records: { has_recommendation_letters: "yes" },
        doc_checks: { ev1: JSON.stringify({ expected: "employment_letter", kind: "cv", match: "no", reason: "", by: "rules", checkedAt: "" }) },
      },
      evidence: [{ id: "ev1", title: "my-cv", deletedAt: null } as never],
      label: (key) => key,
    });
    const keys = items.map((item) => item.key);

    expect(keys).toEqual(["profile", "review-publications", "doc-ev1", "papers-pdf", "letters"]);
    expect(items.find((item) => item.key === "review-publications")!.href).toBe("/petitions/p/intake?step=publications&stage=review");
    expect(items.find((item) => item.key === "doc-ev1")!.text).toContain("looks like a CV, not an employment letter");
  });
});

describe("open-access full text", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it("downloads the newest PMC open-access PDF, and marks other papers", async () => {
    vi.stubEnv("FULLTEXT_LOOKUP", "on");
    vi.stubEnv("NCBI_LOOKUP", "on");
    const { findOpenAccessPdf } = await import("@/lib/pipeline/fulltext");
    const pdf = new TextEncoder().encode("%PDF-1.4 test");

    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        if (url.includes("list-type=2")) {
          return new Response("<ListBucketResult><Contents><Key>metadata/PMC111.1.json</Key></Contents><Contents><Key>metadata/PMC111.2.json</Key></Contents></ListBucketResult>");
        }

        if (url.endsWith("metadata/PMC111.2.json")) {
          return new Response(JSON.stringify({ pdf_url: "s3://pmc-oa-opendata/PMC111.2/PMC111.2.pdf?md5=x", is_retracted: false }));
        }

        if (url.includes("europepmc/webservices")) {
          return new Response(JSON.stringify({ resultList: { result: [] } }));
        }

        if (url === "https://pmc-oa-opendata.s3.amazonaws.com/PMC111.2/PMC111.2.pdf") {
          return new Response(pdf);
        }

        return new Response("", { status: 404 });
      }),
    );

    const found = await findOpenAccessPdf("33087458", "PMC111");
    expect(found.status).toBe("pmc");
    expect(found.url).toBe("https://pmc-oa-opendata.s3.amazonaws.com/PMC111.2/PMC111.2.pdf");

    vi.stubGlobal("fetch", vi.fn(async (url: string) => (url.includes("idconv") ? new Response(JSON.stringify({ records: [{ pmid: "2" }] })) : new Response(JSON.stringify({ resultList: { result: [] } })))));
    expect((await findOpenAccessPdf("2")).status).toBe("not_open_access");
  });
});

describe("CV header and experience (offline rules)", () => {
  it("reads address, degree field, university and current position", () => {
    const cv = `Peng Zhou, Ph.D.
40 Harbor Street, Brookfield, MA 02110
peng.zhou@example.org   +1 617 555 0101
Curriculum Vitae
Education
Ph.D. in Virology, University of Northbridge, 2010
Professional experience
Staff Scientist, Northbridge Institute of Biology, 2021 - present
Publications
PMID: 32015507`;
    const { profile, institutions } = readTextWithRules(cv, "cv").fields;

    expect(profile).toMatchObject({
      full_name: "Peng Zhou",
      address_line1: "40 Harbor Street",
      address_line2: "Brookfield, MA 02110",
      degree: "Doctor of Philosophy",
      degree_field: "Virology",
      degree_university: "University of Northbridge",
      job_title: "Staff Scientist",
      employer: "Northbridge Institute of Biology",
      field_of_expertise: "virology",
    });
    expect(institutions).toContain("Northbridge Institute of Biology");
  });
});
