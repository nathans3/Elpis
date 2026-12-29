import { describe, expect, it } from "vitest";
import { AGENT_TASKS } from "@/lib/agents/catalog";
import { explainPart, jobsFor, PART_BUILD, partsBuiltFrom, presentSources, type BuildContext } from "@/lib/records/build-map";
import { jobHasInputs, jobSignature } from "@/lib/research/job-signature";
import { pickLetterQuotes } from "@/lib/research/letters";
import { pickJournalSentences } from "@/lib/research/journal-pages-open";
import { findOpenCitation, fromSentenceStart, openReading, parseOpenCitations, pickExcerpt, whoPhrase } from "@/lib/research/citing-open";
import { expertLetterBlocks } from "@/lib/drafting/templates/significance";
import { groupRowsByTable } from "@/lib/drafting/context";
import { resolveApplicantRecord, toApplicantProfile } from "@/lib/records/profile";
import type { DraftBlock, EvidenceRow } from "@/lib/types";
import { row } from "../helpers/factories";

const pub = (pmid: string) => row({ criterionKey: "authorship", tableKey: "publications", values: { pmid, journal: "Nature", year: "2020" } });
const letter = (values: Record<string, string>, pdf = true) =>
  row({ criterionKey: "records", tableKey: "recommendation_letters", values, evidenceItemIds: pdf ? ["ev-letter"] : [] });

function context(rows: EvidenceRow[], extra: Partial<BuildContext> = {}): BuildContext {
  const inputs = { records: { full_name: "Maya Okafor" } };

  return {
    rows,
    inputs,
    present: presentSources(rows, inputs),
    jobs: {},
    pipelineRunning: false,
    claude: true,
    signatures: Object.fromEntries((["citations", "news", "letters"] as const).map((job) => [job, jobSignature(job, rows, inputs)])),
    ...extra,
  };
}

describe("what each upload builds", () => {
  it("maps every part of the letter to what builds it", () => {
    const parts = AGENT_TASKS.filter((task) => task.showInNav !== false).map((task) => task.id);
    const unmapped = parts.filter((id) => !PART_BUILD[id]);

    expect(unmapped).toEqual([]);
  });

  it("knows which uploads were given", () => {
    const present = presentSources([pub("1"), letter({ writer_name: "A" })], { records: { full_name: "Maya Okafor", employer: "MIT" } });

    expect([...present].sort()).toEqual(["letters", "pmids", "profile"]);
    // A letter without its PDF is not evidence yet.
    expect(presentSources([letter({ writer_name: "A" }, false)], {}).has("letters")).toBe(false);
  });

  it("PMIDs alone feed most of the letter, and run only the steps that have work", () => {
    expect(partsBuiltFrom("pmids").length).toBeGreaterThanOrEqual(15);
    expect(partsBuiltFrom("letters")).toEqual(["expert_letters"]);

    const jobs = jobsFor([pub("1")], { records: { full_name: "Maya Okafor" } });
    expect(jobs).toContain("citations");
    expect(jobs).toContain("nobel");
    expect(jobs).not.toContain("boards");
    expect(jobs).not.toContain("reviewers");
    expect(jobHasInputs("decisions", [], {})).toBe(false);
    expect(jobHasInputs("references", [], {})).toBe(true);
  });

  it("says why a part is not in the letter", () => {
    const rows = [pub("1")];
    const draft = { included: false, claimed: true, needs: [] };

    // Nothing that builds it was given.
    expect(explainPart("expert_letters", draft, context(rows))).toMatchObject({ state: "needs_upload" });
    expect(explainPart("expert_letters", draft, context(rows)).reason).toMatch(/Recommendation letters/);

    // Given, but the step has not run on this data yet.
    expect(explainPart("third_party_use", draft, context(rows)).state).toBe("building");

    // Running now.
    const running = { state: "running" as const, finished: [], done: 0, total: 1, message: "", log: [], startedAt: "", leaseUntil: new Date(Date.now() + 60_000).toISOString() };
    expect(explainPart("third_party_use", draft, context(rows, { jobs: { citations: running } })).state).toBe("building");

    // The step needs Claude.
    const waiting = { ...running, state: "needs_claude" as const, leaseUntil: undefined };
    expect(explainPart("media_commentary", draft, context(rows, { jobs: { news: waiting }, claude: false })).state).toBe("needs_claude");

    // Ran on this data and found nothing.
    const sig = jobSignature("citations", rows, { records: { full_name: "Maya Okafor" } });
    const done = { ...running, state: "done" as const, leaseUntil: undefined, signature: sig, log: ["No citing paper had open full text."] };
    expect(explainPart("third_party_use", draft, context(rows, { jobs: { citations: done } }))).toMatchObject({
      state: "found_nothing",
      reason: expect.stringMatching(/No citing paper/),
    });

    // Ran, and something only the user can do is left.
    expect(explainPart("third_party_use", { ...draft, needs: ["Attach the citing paper."] }, context(rows, { jobs: { citations: done } })).state).toBe("needs_you");

    // In the letter.
    expect(explainPart("publications_table", { included: true, claimed: true, needs: [] }, context(rows))).toMatchObject({ state: "included", reason: expect.stringMatching(/PMIDs/) });
  });
});

describe("recommendation letters in the petition", () => {
  const LETTER = `Dear Officer,
I am writing in strong support of the petition of Dr. Maya Okafor. I have known Dr. Okafor for five years.
Dr. Okafor's discovery of the gut-homing pathway is a major advance that has transformed how the field designs vaccines for mucosal infections.
Her research has had an outstanding impact on clinical practice, and her findings are now used by laboratories around the world.
Please do not hesitate to contact me with any questions about her exceptional work.
Sincerely, Prof. Jun Lee`;

  it("picks the writer's strongest sentences about the work, never the formalities", () => {
    const picks = pickLetterQuotes(LETTER, "Okafor");

    expect(picks).toHaveLength(2);
    expect(picks[0]!.quote).toMatch(/^Dr\. Okafor's discovery/);
    expect(picks.map((pick) => pick.quote).join(" ")).not.toMatch(/hesitate|I am writing|I have known/);
    expect(picks[0]!.emphasis.length).toBeGreaterThan(0);
  });

  it("builds a table of the experts and quotes only sentences found in the letter", () => {
    const signed = letter({
      writer_name: "Prof. Jun Lee",
      writer_title: "Professor of Immunology",
      writer_institution: "Stanford University",
      relationship: "independent",
      quote: "Her research has had an outstanding impact on clinical practice.",
      quote_verification: "verified",
      quote_2: "A sentence that is not in the letter.",
      quote_2_verification: "not_found",
    });
    const unsigned = letter({ writer_name: "Dr. A. Smith" }, false);
    const warnings: { message: string }[] = [];
    const blocks = expertLetterBlocks({
      criterionKey: "major_significance",
      profile: toApplicantProfile(resolveApplicantRecord({ records: { full_name: "Maya Okafor" } })),
      inputs: {},
      rowsByTable: groupRowsByTable([signed, unsigned]),
      evidence: [],
      warnings: warnings as never,
    });
    const text = blocks.map((block: DraftBlock) => (block.kind === "paragraph" ? block.runs.map((run) => run.text).join("") : block.kind === "table" ? JSON.stringify(block.table.rows) : block.kind === "heading" ? block.text : "")).join("\n");

    expect(text).toMatch(/one expert in my field, who has never worked with me/);
    expect(text).toMatch(/Prof\. Jun Lee/);
    expect(text).toMatch(/Independent expert/);
    expect(text).toMatch(/outstanding impact on clinical practice/);
    expect(text).not.toMatch(/not in the letter/);
    expect(text).not.toMatch(/A\. Smith/);
    expect(warnings.map((warning) => warning.message).join(" ")).toMatch(/Attach the signed letter from Dr\. A\. Smith/);
  });

  it("leaves the part out when no letter is signed", () => {
    expect(
      expertLetterBlocks({ criterionKey: "major_significance", profile: toApplicantProfile(resolveApplicantRecord({})), inputs: {}, rowsByTable: groupRowsByTable([letter({ writer_name: "A" }, false)]), evidence: [] }),
    ).toEqual([]);
  });
});

describe("journal pages without Claude", () => {
  it("quotes only sentences that say what the journal publishes", () => {
    const sentences = [
      "Nature is a weekly international journal publishing the finest peer-reviewed research in all fields of science and technology on the basis of its originality, importance, interdisciplinary interest, timeliness, accessibility, elegance and surprising conclusions.",
      "The acknowledgement section can be used to thank anyone important in the publication of the work who does not qualify for authorship.",
      "It was selected as one of the National Research and Development Platforms for Novel Drugs founded by the Ministry in 2008.",
    ];
    const picked = pickJournalSentences(sentences, "Nature");

    expect(picked.originality).toBe(sentences[0]);
    expect(picked.significance).toBe(sentences[0]);
    expect(picked.about).toBe(sentences[0]);
    expect(pickJournalSentences(sentences.slice(1), "Signal Transduction and Targeted Therapy")).toEqual({});
  });
});

describe("citing papers without Claude", () => {
  const data = {
    data: [
      {
        contexts: ["Building on the receptor map of Okafor et al. [12], we engineered a variant that blocks entry in human cells.", "short"],
        intents: ["methodology"],
        isInfluential: true,
        citingPaper: { title: "Engineered receptors block entry", externalIds: { DOI: "10.1/ABC", PubMed: "999" } },
      },
    ],
  };

  it("reads the citing sentences and why the paper cites the work", () => {
    const citations = parseOpenCitations(data);

    expect(citations[0]).toMatchObject({ doi: "10.1/abc", pmid: "999", influential: true, intents: ["methodology"] });
    expect(citations[0]!.contexts).toHaveLength(1);
    expect(findOpenCitation(citations, { doi: "10.1/ABC", pmid: "", title: "" })).toBeDefined();
    expect(findOpenCitation(citations, { doi: "", pmid: "", title: "Engineered receptors block entry" })).toBeDefined();
  });

  it("quotes a sentence only when it is in the PDF, and describes the use from open metadata", () => {
    const [citation] = parseOpenCitations(data);

    expect(pickExcerpt(citation!.contexts, () => false)).toBe("");
    expect(pickExcerpt(citation!.contexts, () => true)).toMatch(/^Building on the receptor map/);
    // A context cut mid-sentence is quoted from its next full sentence, or not at all.
    expect(fromSentenceStart("6a), infection of T cells has been observed in vitro 15–17 .")).toBe("");
    expect(fromSentenceStart("of cells. Okafor et al. showed that the receptor binds the spike protein.")).toBe("Okafor et al. showed that the receptor binds the spike protein.");

    const reading = openReading({
      who: whoPhrase("Harvard University", ["Harvard Medical School"], ["United States"]),
      intents: citation!.intents,
      influential: true,
      timesCited: 2,
      citing: { title: "Engineered receptors block entry", journal: "Cell", year: 2023 },
      mine: { title: "A receptor map." },
    });

    expect(reading.commentary).toBe("Researchers at Harvard University applied my methods in their own research (Cell, 2023)");
    expect(reading.narrative).toMatch(/citing my paper “A receptor map”\.$/);
    expect(reading.howUsed).toBe("methods");
    expect(whoPhrase("", [], ["Japan"])).toBe("Researchers in Japan");
  });
});
