import { describe, expect, it } from "vitest";
import { draftSection } from "@/lib/drafting/engine";
import { groupRowsByTable } from "@/lib/drafting/context";
import { assemblePetition } from "@/lib/documents/assemble";
import type { EvidenceItem } from "@/lib/types";
import { evidence, row } from "../helpers/factories";

/**
 * Domain-level integration: upload evidence -> draft sections -> assemble.
 * Exhibits are numbered in the order the letter first cites them (as in the
 * reference petition), whatever order the files were uploaded in; files the
 * letter never cites are not exhibits.
 */
describe("evidence -> draft -> assemble", () => {
  it("numbers exhibits by first citation and leaves out uncited files", () => {
    // Uploaded in the "wrong" order: the review email first, an unused file in between.
    const reviewEv = evidence({ id: "rev", orderIndex: 0, title: "Review email" });
    const unused = evidence({ id: "unused", orderIndex: 1, title: "Unused draft" });
    const pub = evidence({ id: "pub", orderIndex: 2, title: "Publication PDF" });
    const evidenceList: EvidenceItem[] = [reviewEv, unused, pub];

    const rows = [
      row({ criterionKey: "authorship", tableKey: "publications", values: { year: "2021", journal: "eLife", title: "A paper" }, evidenceItemIds: ["pub"] }),
      row({ criterionKey: "judging", tableKey: "manuscript_reviews", values: { year: "2021", journal: "PeerJ", title: "A study" }, evidenceItemIds: ["rev"] }),
    ];
    const profile = { fullName: "Dr. Test", field: "cell biology", employer: "UCSD", jobTitle: "SRA" };
    const drafts = ["authorship", "judging"].map((criterionKey) =>
      draftSection({ criterionKey, profile, inputs: {}, rowsByTable: groupRowsByTable(rows), evidence: evidenceList }),
    );
    const petition = assemblePetition({ title: "Petition", applicant: profile, drafts, evidence: evidenceList });

    // Judging (II) comes before authorship (III), so the review is cited first.
    expect(petition.exhibitIndex.map((e) => [e.number, e.title])).toEqual([
      [1, "Review email"],
      [2, "Publication PDF"],
    ]);
    expect(citationText(petition, "judging")).toContain("Exhibit 1");
    expect(citationText(petition, "authorship")).toContain("Exhibit 2");
    expect(petition.unresolvedCitationCount).toBe(0);
  });

  it("leaves a citation to deleted evidence unresolved", () => {
    const pub = evidence({ id: "pub", orderIndex: 0, title: "Publication PDF", deletedAt: "2026-01-01T00:00:00Z" });
    const rows = [
      row({ criterionKey: "authorship", tableKey: "publications", values: { year: "2021", journal: "eLife", title: "A paper" }, evidenceItemIds: ["pub"] }),
    ];
    const profile = { fullName: "Dr. Test", field: "cell biology", employer: "UCSD", jobTitle: "SRA" };
    const draft = draftSection({ criterionKey: "authorship", profile, inputs: {}, rowsByTable: groupRowsByTable(rows), evidence: [pub] });
    const petition = assemblePetition({ title: "Petition", applicant: profile, drafts: [draft], evidence: [pub] });

    expect(petition.exhibitIndex).toEqual([]);
    expect(petition.unresolvedCitationCount).toBeGreaterThan(0);
  });
});
function citationText(
  petition: ReturnType<typeof assemblePetition>,
  criterionKey: string,
): string {
  const section = petition.sections.find((s) => s.criterionKey === criterionKey);

  if (!section) {
    return "";
  }

  const parts: string[] = [];

  for (const block of section.blocks) {
    if (block.kind === "table") {
      for (const bodyRow of block.table.rows) {
        for (const cell of bodyRow) {
          parts.push(...cell.map((run) => run.text));
        }
      }
    }

    if (block.kind === "paragraph" || block.kind === "pullquote") {
      parts.push(...block.runs.map((run) => run.text));
    }
  }

  return parts.join(" ");
}
