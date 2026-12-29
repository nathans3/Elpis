import { describe, expect, it } from "vitest";
import { draftSection } from "@/lib/drafting/engine";
import { groupRowsByTable } from "@/lib/drafting/context";
import type { DraftInput } from "@/lib/drafting/context";
import { evidence, row } from "../helpers/factories";

function baseInput(overrides: Partial<DraftInput>): DraftInput {
  return {
    criterionKey: overrides.criterionKey ?? "judging",
    profile: overrides.profile ?? {
      fullName: "Dr. Test",
      field: "cell biology",
      employer: "UCSD",
      jobTitle: "SRA",
    },
    inputs: overrides.inputs ?? {},
    rowsByTable: overrides.rowsByTable ?? {},
    evidence: overrides.evidence ?? [],
  };
}

describe("draftSection - judging", () => {
  it("renders a review table and a grounded summary", () => {
    const ev = evidence({ id: "ev-r1" });
    const input = baseInput({
      criterionKey: "judging",
      evidence: [ev],
      rowsByTable: groupRowsByTable([
        row({
          criterionKey: "judging",
          tableKey: "manuscript_reviews",
          values: { year: "2021", journal: "PeerJ", manuscript_title: "A study" },
          evidenceItemIds: [ev.id],
        }),
      ]),
    });

    const draft = draftSection(input);
    const hasTable = draft.blocks.some((b) => b.kind === "table");
    expect(hasTable).toBe(true);
    expect(draft.status).toBe("ready");
  });
});

describe("draftSection - major significance", () => {
  it("uses significance language distinct from originality", () => {
    const input = baseInput({
      criterionKey: "major_significance",
      evidence: [evidence({ id: "ev-about" }), evidence({ id: "ev-pub" })],
      rowsByTable: groupRowsByTable([
        row({
          criterionKey: "authorship",
          tableKey: "publications",
          values: { year: "2021", journal: "Journal of Experimental Medicine", title: "A paper" },
          evidenceItemIds: ["ev-pub"],
        }),
        row({
          criterionKey: "records",
          tableKey: "quotes",
          values: {
            subject_type: "journal",
            subject: "Journal of Experimental Medicine",
            subject_key: "journal of experimental medicine",
            kind: "significance",
            quote: "Articles present comprehensive studies providing novel and significant insight.",
            emphasis: "novel and significant insight",
            source_evidence: "ev-about",
            verification: "verified",
          },
        }),
      ]),
    });

    const draft = draftSection(input);
    const text = draft.blocks
      .flatMap((block) => (block.kind === "paragraph" ? block.runs.map((run) => run.text) : []))
      .join("");

    expect(text).toContain("strong scientific caliber of my research findings");
    expect(text).not.toContain("original scientific work");
  });
});

describe("draftSection - original contributions", () => {
  const pdf = evidence({ id: "ev-about-jem", title: "About Journal of Experimental Medicine" });
  const pub = row({
    id: "pub-jem",
    criterionKey: "authorship",
    tableKey: "publications",
    values: { year: "2023", journal: "Journal of Experimental Medicine", title: "A paper" },
    evidenceItemIds: ["ev-pub"],
  });
  const quote = (verification: string) =>
    row({
      criterionKey: "records",
      tableKey: "quotes",
      values: {
        subject_type: "journal",
        subject: "Journal of Experimental Medicine",
        subject_key: "journal of experimental medicine",
        kind: "originality",
        quote: "JEM publishes papers providing novel conceptual insight",
        emphasis: "novel",
        source_evidence: "ev-about-jem",
        verification,
      },
    });

  it("builds the journal example from a verified registry quote", () => {
    const draft = draftSection(
      baseInput({
        criterionKey: "original_contributions",
        evidence: [pdf, evidence({ id: "ev-pub" })],
        rowsByTable: groupRowsByTable([pub, quote("verified")]),
      }),
    );
    const example = draft.blocks.find(
      (b) => b.kind === "paragraph" && b.runs.some((r) => r.text.includes("Editorial policy of the journal states")),
    );

    expect(example).toBeDefined();

    if (example && example.kind === "paragraph") {
      expect(example.runs.some((r) => r.bold && r.text === "novel")).toBe(true);
      expect(example.runs.some((r) => r.text.includes("[emphasis added]"))).toBe(true);
      expect(example.runs.some((r) => r.exhibitRef?.includes("ev-about-jem"))).toBe(true);
      expect(example.runs.some((r) => r.exhibitRef?.includes("ev-pub"))).toBe(true);
    }

    expect(draft.warnings.filter((w) => w.level === "critical")).toEqual([]);
  });

  it("never prints a quote that was not found in its PDF", () => {
    const draft = draftSection(
      baseInput({
        criterionKey: "original_contributions",
        evidence: [pdf],
        rowsByTable: groupRowsByTable([pub, quote("not_found")]),
      }),
    );
    const text = JSON.stringify(draft.blocks);

    expect(text).not.toContain("novel conceptual insight");
    expect(draft.warnings.some((w) => w.code === "needs_input")).toBe(true);
  });
});
