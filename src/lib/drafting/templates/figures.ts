import type { DraftBlock, EvidenceRow } from "@/lib/types";
import type { DraftInput } from "../context";
import { rows } from "./part1";

export { FIGURE_PLACEMENTS } from "@/lib/figures/placements";

/**
 * Uploaded screenshot figures (e.g. an Altmetric news map, a citation world
 * map). Each one names where it goes; the subsection that owns that place
 * inserts it, and the assembler numbers it with the generated charts.
 */

export function uploadedFigureId(row: EvidenceRow): string {
  return `upload:${row.id}`;
}

function placed(input: DraftInput, placement: string): EvidenceRow[] {
  return rows(input, "figures").filter(
    (row) =>
      row.values.placement === placement &&
      (row.values.image ?? "").trim() !== "" &&
      (row.values.caption ?? "").trim() !== "",
  );
}

export function uploadedFigureIds(input: DraftInput, placement: string): string[] {
  return placed(input, placement).map(uploadedFigureId);
}

export function uploadedFigureBlocks(input: DraftInput, placement: string): DraftBlock[] {
  return placed(input, placement).map((row) => ({
    kind: "figure",
    figure: {
      id: uploadedFigureId(row),
      caption: row.values.caption!.trim(),
      image: { storagePath: row.values.image!.trim(), rowId: row.id },
    },
  }));
}
