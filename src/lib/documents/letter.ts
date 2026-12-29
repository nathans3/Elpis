import type { ApplicantProfile } from "@/lib/drafting/context";
import type { EvidenceItem, EvidenceRow, SectionDraft } from "@/lib/types";
import { listCriteria } from "@/lib/criteria/registry";
import { groupRowsByTable } from "@/lib/drafting/context";
import { draftSection } from "@/lib/drafting/engine";
import { appendixBlocks } from "@/lib/drafting/templates/significance";
import { assemblePetition, type AssembledPetition } from "./assemble";
import { withExhibitTitles } from "@/lib/exhibits/titles";

/**
 * Draft every section from the current record and assemble the letter.
 * Shared by the export (server) and the live previews (browser), so the
 * exhibit and table numbers shown while editing are the filed ones.
 */
export function assembleLetter(input: {
  title: string;
  applicant: ApplicantProfile;
  inputs: Record<string, Record<string, string>>;
  rows: EvidenceRow[];
  evidence: EvidenceItem[];
  /** Extra warnings to carry per section (e.g. saved AI review notes). */
  extraWarnings?: (criterionKey: string) => SectionDraft["warnings"];
}): AssembledPetition {
  const { applicant, inputs, rows } = input;
  const evidence = withExhibitTitles(
    input.evidence.filter((item) => item.deletedAt === null),
    { rows, inputs },
  );
  const rowsByTable = groupRowsByTable(rows);
  const drafts = listCriteria().map((criterion) => {
    const draft = draftSection({
      criterionKey: criterion.key,
      profile: applicant,
      inputs: inputs[criterion.key] ?? {},
      rowsByTable,
      evidence,
    });

    return { ...draft, warnings: [...draft.warnings, ...(input.extraWarnings?.(criterion.key) ?? [])] };
  });

  const assembled = assemblePetition({
    title: input.title,
    applicant,
    drafts,
    evidence,
    inputs,
    reviewCount: rows.filter((row) => row.tableKey === "manuscript_reviews").length,
    appendices: [
      {
        title: "Appendix A",
        claimKey: "original_contributions",
        blocks: appendixBlocks({
          criterionKey: "major_significance",
          profile: applicant,
          inputs: inputs.major_significance ?? {},
          rowsByTable,
          evidence,
        }),
      },
    ],
  });

  // Journal titles are set in italics in the letter, as in the reference.
  const journals = rows
    .filter((row) => ["publications", "manuscript_reviews", "editorial_boards", "journal_profiles"].includes(row.tableKey))
    // Raw PubMed names may end in a cut-off place qualifier: "Journal of Immunology (Baltimore, Md".
    .map((row) => (row.values.journal?.trim() ?? "").replace(/\s*\([^()]*$/, "").trim())
    .filter(Boolean);

  return { ...assembled, italicTerms: [...new Set(journals)] };
}
