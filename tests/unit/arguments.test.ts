import { describe, expect, it } from "vitest";
import {
  ARGUMENT_PREFIX,
  argumentFor,
  argumentSlots,
  factsHash,
  slotRecord,
  validateArgument,
  type SavedArgument,
} from "@/lib/drafting/argument/slots";
import { draftSection } from "@/lib/drafting/engine";
import type { EvidenceRow } from "@/lib/types";

const profile = { fullName: "Dr. Jane Doe", field: "cell biology", employer: "Example University", jobTitle: "Postdoctoral Scholar" };
const pub = (id: string, year: string): EvidenceRow => ({
  id,
  petitionId: "p",
  criterionKey: "authorship",
  tableKey: "publications",
  rowIndex: Number(id.slice(1)),
  values: { year, journal: "Cells", title: `Paper ${id}` },
  evidenceItemIds: [],
});
const rowsByTable = { publications: [pub("p1", "2019"), pub("p2", "2023")] };

describe("argument checks", () => {
  const facts = { standard: "s", facts: ["I have published 2 papers between 2019 and 2023."], numbers: ["2", "2019", "2023"] };

  it("accepts a grounded paragraph", () => {
    expect(validateArgument("Since 2019 I have published 2 papers, and I will keep building this work in the United States.", facts)).toEqual({ ok: true, problems: [] });
  });

  it("rejects quotations, numbers that are not in the record, and overclaiming", () => {
    expect(validateArgument("My work was called “important”.", facts).problems[0]).toMatch(/quotation marks/);
    expect(validateArgument("I have published 14 papers since 2015.", facts).problems.join(" ")).toMatch(/14, 2015/);
    expect(validateArgument("My unprecedented findings changed the field.", facts).problems[0]).toMatch(/overstates/);
  });
});

describe("accepted arguments in the letter", () => {
  const inputs = { benefit_statement: "Cell biology underpins new treatments." };
  const slot = argumentSlots({ criterionKey: "prospective_benefit", rowsByTable, inputs, record: slotRecord(profile) })[0]!;
  const saved = (text: string, hash = factsHash(slot.facts)): Record<string, string> => ({
    ...inputs,
    [`${ARGUMENT_PREFIX}benefit`]: JSON.stringify({ text, factsHash: hash, model: "claude-opus-5-5", promptVersion: "t", origin: "ai", savedAt: "" } satisfies SavedArgument),
  });

  it("offers the slot with only facts from the record", () => {
    expect(slot.facts.facts).toContain("I have published 2 peer-reviewed papers between 2019 and 2023.");
    expect(slot.facts.facts.join(" ")).toContain("Postdoctoral Scholar at Example University");
  });

  it("prints an accepted paragraph, and falls back when the record changed", () => {
    const text = "Working at Example University, I will continue research in cell biology that serves patients in the United States.";
    const draft = draftSection({ criterionKey: "prospective_benefit", profile, inputs: saved(text), rowsByTable, evidence: [] });
    const body = draft.blocks.flatMap((block) => (block.kind === "paragraph" ? [block.runs.map((run) => run.text).join("")] : [])).join("\n");

    expect(body).toContain(text);
    expect(argumentFor({ criterionKey: "prospective_benefit", rowsByTable, inputs: saved(text, "old"), profile }, "benefit")).toBeNull();
  });
});
