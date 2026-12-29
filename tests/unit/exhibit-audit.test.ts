import { describe, expect, it } from "vitest";
import { assembleLetter } from "@/lib/documents/letter";
import { resolveApplicantRecord, toApplicantProfile } from "@/lib/records/profile";
import { getTableSchema } from "@/lib/criteria/registry";
import { FULL_PETITION } from "../fixtures/full-petition";
import { evidence, row } from "../helpers/factories";

/**
 * Every document the record attaches is an exhibit: the assembled letter
 * cites it, so it is numbered and filed in the bundle.
 */
describe("every attached document becomes an exhibit", () => {
  const extraEvidence = [
    evidence({ id: "ev-rev-done", orderIndex: 900, title: "Review completed" }),
    evidence({ id: "ev-rev-invite", orderIndex: 901, title: "Review invitation" }),
    evidence({ id: "ev-pres", orderIndex: 902, title: "Presentation evidence" }),
    evidence({ id: "ev-board", orderIndex: 903, title: "Board page" }),
  ];
  const extraRows = [
    row({
      id: "rev-extra",
      criterionKey: "judging",
      tableKey: "manuscript_reviews",
      rowIndex: 99,
      values: { year: "2024", journal: "Journal of Imaginary Results", manuscript_title: "A fictional manuscript", completion_pdf: "ev-rev-done", invitation_pdf: "ev-rev-invite" },
      evidenceItemIds: ["ev-rev-done", "ev-rev-invite"],
    }),
    row({
      id: "pres-extra",
      criterionKey: "authorship",
      tableKey: "presentations",
      rowIndex: 99,
      values: { year: "2024", conference: "Imaginary Congress", abstract_title: "Fictional poster", presentation_type: "poster", presentation_pdf: "ev-pres" },
      evidenceItemIds: ["ev-pres"],
    }),
    row({
      id: "board-extra",
      criterionKey: "judging",
      tableKey: "editorial_boards",
      rowIndex: 99,
      values: { journal: "Journal of Imaginary Results", role: "Editorial Review Board", found_by: "elpis", board_status: "found" },
      evidenceItemIds: ["ev-board"],
    }),
  ];
  const rows = [...FULL_PETITION.rows, ...extraRows];
  const all = [...FULL_PETITION.evidence, ...extraEvidence];
  const { inputs } = FULL_PETITION;
  const letter = assembleLetter({ title: "P", applicant: toApplicantProfile(resolveApplicantRecord(inputs)), inputs, rows, evidence: all });
  const cited = new Set(letter.exhibitIndex.map((exhibit) => exhibit.evidenceItemId));

  it("cites every PDF the record points to", () => {
    const used = new Map<string, string>();

    for (const key of ["cv", "employment_letter", "degree_certificate", "prior_decision"]) {
      if (inputs.records?.[key]) used.set(inputs.records[key]!, `records.${key}`);
    }

    for (const entry of rows) {
      entry.evidenceItemIds.forEach((id) => used.set(id, `${entry.tableKey} row`));

      for (const field of getTableSchema(entry.criterionKey, entry.tableKey)?.fields ?? []) {
        if (field.type === "evidence" && entry.values[field.id]) used.set(entry.values[field.id]!, `${entry.tableKey}.${field.id}`);
      }
    }

    expect([...used].filter(([id]) => !cited.has(id))).toEqual([]);
  });

  it("files a review's invitation, a presentation's evidence and a board page", () => {
    for (const id of ["ev-rev-done", "ev-rev-invite", "ev-pres", "ev-board"]) {
      expect(cited.has(id)).toBe(true);
    }
  });
});
