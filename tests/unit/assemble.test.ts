import { describe, expect, it } from "vitest";
import { assemblePetition, canExport } from "@/lib/documents/assemble";
import type { SectionDraft } from "@/lib/types";
import { evidence } from "../helpers/factories";

const applicant = {
  fullName: "Dr. Test",
  field: "cell biology",
  employer: "UCSD",
  jobTitle: "SRA",
};

describe("assemblePetition", () => {
  it("orders sections by criterion registry order and resolves citations", () => {
    const evA = evidence({ id: "a", orderIndex: 0, title: "Employment letter" });
    const evB = evidence({ id: "b", orderIndex: 1, title: "Review email" });

    const drafts: SectionDraft[] = [
      {
        criterionKey: "judging",
        status: "ready",
        generatorVersion: "test",
        warnings: [],
        blocks: [
          {
            kind: "paragraph",
            runs: [
              { text: "Reviewed for a journal " },
              { text: "", exhibitRef: ["b"] },
            ],
          },
        ],
      },
      {
        criterionKey: "continued_work",
        status: "ready",
        generatorVersion: "test",
        warnings: [],
        blocks: [
          {
            kind: "paragraph",
            runs: [{ text: "Employed ", exhibitRef: undefined }, { text: "", exhibitRef: ["a"] }],
          },
        ],
      },
    ];

    const result = assemblePetition({
      title: "Petition",
      applicant,
      drafts,
      evidence: [evA, evB],
    });

    // continued_work (order 10) comes before judging (order 20).
    expect(result.sections.map((s) => s.criterionKey)).toEqual([
      "continued_work",
      "judging",
    ]);
    expect(result.unresolvedCitationCount).toBe(0);

    const judging = result.sections.find((s) => s.criterionKey === "judging")!;
    const para = judging.blocks[0];
    if (para?.kind === "paragraph") {
      expect(para.runs.some((r) => r.text === "Exhibit 2")).toBe(true);
    }
    // No profile yet: the cover letter has "[needs input]", so export is blocked.
    expect(result.needsInputCount).toBeGreaterThan(0);
    expect(canExport(result)).toBe(false);
  });

  it("counts unresolved citations and blocks export", () => {
    const drafts: SectionDraft[] = [
      {
        criterionKey: "judging",
        status: "ready",
        generatorVersion: "test",
        warnings: [],
        blocks: [
          {
            kind: "paragraph",
            runs: [{ text: "", exhibitRef: ["missing"] }],
          },
        ],
      },
    ];

    const result = assemblePetition({
      title: "Petition",
      applicant,
      drafts,
      evidence: [],
    });

    expect(result.unresolvedCitationCount).toBe(1);
    expect(canExport(result)).toBe(false);
  });
});
