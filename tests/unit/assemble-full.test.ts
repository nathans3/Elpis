import { describe, expect, it } from "vitest";
import { assemblePetition, canExport, resolveForPreview } from "@/lib/documents/assemble";
import type { DraftBlock, SectionDraft } from "@/lib/types";
import { evidence } from "../helpers/factories";

const record = {
  full_name: "Dr. Jane Q. Doe, Ph.D.",
  address_line1: "100 Example Street",
  address_line2: "Ann Arbor, MI 48109",
  phone: "+1 555-0100",
  email: "jane@example.org",
  field_of_expertise: "cell and molecular biology",
  employer: "University of Michigan",
  job_title: "Postdoctoral Scholar",
  employment_letter_title: "Postdoctoral Scholar appointment letter",
  employment_letter: "ev-emp",
  degree: "Ph.D.",
  degree_field: "Cell Biology",
  degree_university: "Example University",
  degree_country: "Canada",
  degree_certificate: "ev-phd",
  cv: "ev-cv",
  has_recommendation_letters: "yes",
  prior_decision: "ev-decision",
  prior_officer_id: "XM0000",
  letter_date: "2024-09-16",
  uscis_address: "USCIS\nAttn: I-140\nExample Box\nCity, ST 00000",
};

const applicant = { fullName: "Dr. Jane Q. Doe, Ph.D.", field: "cell and molecular biology", employer: null, jobTitle: null };

const ev = [
  evidence({ id: "ev-emp", orderIndex: 0, title: "Employment letter" }),
  evidence({ id: "ev-phd", orderIndex: 1, title: "Ph.D. certificate" }),
  evidence({ id: "ev-cv", orderIndex: 2, title: "CV" }),
  evidence({ id: "ev-decision", orderIndex: 3, title: "Prior decision" }),
  evidence({ id: "ev-pub", orderIndex: 4, title: "Publication" }),
];

function draft(criterionKey: string, blocks: DraftBlock[]): SectionDraft {
  return { criterionKey, status: "ready", generatorVersion: "test", warnings: [], blocks };
}

const drafts: SectionDraft[] = [
  draft("continued_work", [
    { kind: "heading", level: 3, text: "Employment Letter" },
    { kind: "paragraph", runs: [{ text: "Employed " }, { text: "", exhibitRef: ["ev-emp"] }] },
    { kind: "heading", level: 3, text: "Personal statement" },
    { kind: "paragraph", runs: [{ text: "I affirm." }] },
  ]),
  draft("judging", [
    { kind: "heading", level: 3, text: "Evidences of my participation as a reviewer of manuscripts" },
    {
      kind: "table",
      table: { id: "reviews", caption: "Summary of my participation as a reviewer of manuscripts", headers: ["No"], rows: [[[{ text: "1" }]]] },
    },
    {
      kind: "paragraph",
      runs: [
        { text: "I reviewed 1 manuscript [" },
        { text: "", tableRef: "reviews" },
        { text: "]. I have met the " },
        { text: "", ordinalRef: "judging" },
        { text: " criterion." },
      ],
    },
  ]),
  draft("authorship", [
    { kind: "heading", level: 3, text: "Evidence of my authorship of original articles in scientific journals" },
    {
      kind: "table",
      table: { id: "publications", caption: "List of journals where I published my original research findings", headers: ["No"], rows: [[[{ text: "1" }]]] },
    },
    {
      kind: "paragraph",
      runs: [{ text: "See " }, { text: "", tableRef: "publications" }, { text: "; " }, { text: "", ordinalRef: "authorship" }, { text: "." }],
    },
  ]),
  draft("original_contributions", [
    { kind: "heading", level: 3, text: "News media highlighted the novelty" },
    { kind: "paragraph", runs: [{ text: "Novel." }] },
    { kind: "heading", level: 3, text: "Journals accept only original work" },
    { kind: "paragraph", runs: [{ text: "Original." }] },
  ]),
  draft("major_significance", [
    { kind: "heading", level: 3, text: "Widespread commentary" },
    { kind: "paragraph", runs: [{ text: "I have met the " }, { text: "", ordinalRef: "original_contributions" }, { text: " criterion." }] },
  ]),
  draft("sustained_acclaim", [
    { kind: "heading", level: 3, text: "Sustained publications" },
    { kind: "paragraph", runs: [{ text: "Sustained." }] },
  ]),
  draft("top_of_field", [{ kind: "paragraph", runs: [{ text: "Top." }] }]),
  draft("prospective_benefit", [{ kind: "paragraph", runs: [{ text: "Benefit." }] }]),
  draft("awards", [{ kind: "paragraph", runs: [{ text: "Not claimed by default." }] }]),
];

function text(blocks: DraftBlock[]): string {
  return blocks
    .map((block) =>
      block.kind === "heading"
        ? `${block.label ?? ""} ${block.text}`.trim()
        : block.kind === "table"
          ? block.table.caption ?? ""
          : block.kind === "bullets"
            ? block.items.map((item) => item.map((run) => run.text).join("")).join("\n")
            : block.kind === "figure"
              ? `[${block.figure.caption}]`
              : block.runs.map((run) => run.text).join(""),
    )
    .join("\n");
}

describe("full petition assembly", () => {
  const petition = assemblePetition({
    title: "Petition",
    applicant,
    drafts,
    evidence: ev,
    inputs: { records: record },
    reviewCount: 1,
  });

  it("numbers sections in petition order with Part headings and the IV group", () => {
    expect(petition.sections.map((s) => [s.label, s.criterionKey, s.partHeading])).toEqual([
      ["I", "continued_work", null],
      ["II", "judging", "Part 1 Analysis"],
      ["III", "authorship", null],
      ["IV", "original_contributions", null],
      ["V", "sustained_acclaim", "Part 2 Analysis"],
      ["VI", "top_of_field", null],
      ["VII", "prospective_benefit", null],
    ]);
    expect(petition.sections[3]!.criterionKeys).toEqual(["original_contributions", "major_significance"]);
  });

  it("labels subsections like the reference: (II.A), (IV.A1), (IV.B1)", () => {
    expect(text(petition.sections[1]!.blocks)).toContain(
      "(II.A) Evidences of my participation as a reviewer of manuscripts",
    );
    const iv = text(petition.sections[3]!.blocks);
    expect(iv).toContain(
      "The plain language of this criterion requires evidence that my contribution is (A) original, (B) of major significance to a scientific field.",
    );
    expect(iv).toContain("(IV.A) Original scientific contributions");
    expect(iv).toContain("(IV.A1) News media highlighted the novelty");
    expect(iv).toContain("(IV.A2) Journals accept only original work");
    expect(iv).toContain("(IV.B) Major significance of my contributions");
    expect(iv).toContain("(IV.B1) Widespread commentary");
  });

  it("numbers tables in document order and resolves table refs and ordinals", () => {
    const judging = text(petition.sections[1]!.blocks);
    const authorship = text(petition.sections[2]!.blocks);

    expect(judging).toContain("Table 1: Summary of my participation as a reviewer of manuscripts");
    expect(judging).toContain("I reviewed 1 manuscript [Table 1]. I have met the first criterion.");
    expect(authorship).toContain("Table 2: List of journals where I published my original research findings");
    expect(authorship).toContain("See Table 2; second.");
    expect(text(petition.sections[3]!.blocks)).toContain("I have met the third criterion.");
  });

  it("writes the cover letter from the record and claimed criteria", () => {
    expect(petition.cover.letterhead).toEqual([
      "Dr. Jane Q. Doe, Ph.D.",
      "100 Example Street",
      "Ann Arbor, MI 48109",
      "Phone: +1 555-0100",
      "e-mail: jane@example.org",
      "16 September 2024",
    ]);
    expect(petition.cover.addressee).toEqual(["USCIS", "Attn: I-140", "Example Box", "City, ST 00000"]);
    const body = text(petition.cover.body);
    expect(body).toContain(
      "Thank you for your time to evaluate my I-140 petition. I am currently employed at University of Michigan as a Postdoctoral Scholar [Exhibit 1]. I received my Ph.D. (Cell Biology) from Example University, Canada [Exhibit 2]. Herewith I am enclosing my C.V. for your reference [Exhibit 3].",
    );
    expect(body).toContain("First, I have provided documentation to establish that I will continue to work in my claimed area of expertise.");
    expect(body).toContain("Next, I have addressed how I meet the following three regulatory criteria for the EB-1A category:");
    expect(body).toContain(
      "Evidence of my original scientific contributions of major significance to the field [8 C.F.R. § 204.5(h)(3)(v)]",
    );
    expect(body).toContain("Next, I have elaborated on how I meet the two criteria listed below:");
    expect(body).toContain("Finally, I have summarized how my future stay in the United States will substantially benefit this country.");
    expect(body).not.toContain("prizes or awards");
  });

  it("builds the TOC, conclusion and acknowledgements, and allows export", () => {
    expect(petition.toc.slice(0, 4).map((e) => `${e.label} ${e.title}`.trim())).toEqual([
      "(I) Documentation to establish that I will continue to work in my claimed area of expertise",
      "(I.A) Employment Letter",
      "(I.B) Personal statement",
      "Part 1 Analysis",
    ]);
    expect(petition.toc.slice(-3).map((e) => e.title)).toEqual(["Conclusion", "Acknowledgements", "Exhibits"]);
    expect(text(petition.conclusion)).toContain(
      "I am an extraordinary researcher who seeks to remain in the United States to continue work in the field of cell and molecular biology. My extraordinary ability has been demonstrated by sustained international acclaim",
    );
    expect(text(petition.conclusion)).toContain("recognition of expertise by journals seeking my services to review manuscripts");
    expect(text(petition.acknowledgements)).toContain("I am grateful to the immigration officer XM0000 who carefully reviewed");
    expect(petition.footer).toBe("Dr. Jane Q. Doe, Ph.D.’s Immigration Petition (EB-1A)");
    expect(petition.needsInputCount).toBe(0);
    expect(petition.unresolvedCitationCount).toBe(0);
    expect(canExport(petition)).toBe(true);
  });

  it("drops unclaimed criteria and renumbers ordinals", () => {
    const withoutJudging = assemblePetition({
      title: "Petition",
      applicant,
      drafts,
      evidence: ev,
      inputs: { records: record, claims: { claimed: JSON.stringify({ judging: false }) } },
    });

    expect(withoutJudging.sections.map((s) => s.label + ":" + s.criterionKey)).toEqual([
      "I:continued_work",
      "II:authorship",
      "III:original_contributions",
      "IV:sustained_acclaim",
      "V:top_of_field",
      "VI:prospective_benefit",
    ]);
    expect(text(withoutJudging.sections[1]!.blocks)).toContain("See Table 1; first.");
    expect(text(withoutJudging.cover.body)).toContain("following two regulatory criteria");
    expect(text(withoutJudging.conclusion)).not.toContain("review manuscripts");
  });

  it("keeps IV.B as B when IV.A has no content yet", () => {
    const onlyMajor = assemblePetition({
      title: "Petition",
      applicant,
      drafts: drafts.filter((d) => d.criterionKey !== "original_contributions"),
      evidence: ev,
      inputs: { records: record },
    });
    const iv = text(onlyMajor.sections.find((s) => s.criterionKey === "original_contributions")!.blocks);

    expect(iv).toContain("(IV.B) Major significance of my contributions");
    expect(iv).toContain("(IV.B1) Widespread commentary");
    expect(iv).not.toContain("(IV.A)");
  });

  it("resolves a single draft for the live preview", () => {
    const resolved = resolveForPreview(drafts[1]!.blocks, ev);
    expect(text(resolved)).toContain("I reviewed 1 manuscript [Table 1]. I have met the first criterion.");
  });
});
