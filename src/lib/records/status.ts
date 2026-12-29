import type { SectionDraft } from "@/lib/types";
import { CLAIMS, PROFILE_INPUTS, claimKeyOf, listCriteria } from "@/lib/criteria/registry";
import type { CriterionDefinition } from "@/lib/criteria/schema";
import { isIncluded, type ClaimState } from "./claims";

/**
 * Dashboard status for each petition section, from its saved draft and the
 * claims: Not claimed / Not started / Needs your input / Ready.
 */

export type SectionStatus = "not_claimed" | "not_started" | "needs_input" | "ready";

export interface SectionCard {
  key: string;
  titleKey: string;
  claimKey: string;
  claimable: boolean;
  /** One of the USCIS regulatory criteria (at least 3 are needed). */
  regulatory: boolean;
  status: SectionStatus;
  /** Warnings still asking the user for something. */
  openItems: number;
}

export function sectionCards(
  drafts: SectionDraft[],
  claims: ClaimState,
  claimableKeys: Set<string>,
): SectionCard[] {
  const byKey = new Map(drafts.map((draft) => [draft.criterionKey, draft]));

  return listCriteria()
    .filter((criterion) => criterion.maturity === "template" || claims[claimKeyOf(criterion)])
    .map((criterion: CriterionDefinition) => {
      const draft = byKey.get(criterion.key);
      // Open items: flagged warnings plus any "[needs input]" left in the text.
      const openItems =
        (draft?.warnings.filter((w) => w.code === "needs_input" || w.level === "critical").length ?? 0) +
        (draft ? countPlaceholders(draft.blocks) : 0);
      let status: SectionStatus;

      if (!isIncluded(criterion, claims)) {
        status = "not_claimed";
      } else if (!draft || draft.blocks.length === 0) {
        status = "not_started";
      } else if (openItems > 0 || draft.status === "needs_review") {
        status = "needs_input";
      } else {
        status = "ready";
      }

      return {
        key: criterion.key,
        titleKey: criterion.titleKey,
        claimKey: claimKeyOf(criterion),
        claimable: claimableKeys.has(claimKeyOf(criterion)),
        regulatory: CLAIMS.some((claim) => claim.key === claimKeyOf(criterion) && claim.kind === "regulatory"),
        status,
        openItems,
      };
    });
}

/** Required profile fields still empty (for the "Your record" card). */
export function missingProfileFields(records: Record<string, string> | undefined): string[] {
  return PROFILE_INPUTS.filter((field) => field.required && !(records?.[field.id] ?? "").trim()).map(
    (field) => field.labelKey,
  );
}

/** "[needs input]" placeholders left in a draft's text, tables and lists. */
function countPlaceholders(blocks: SectionDraft["blocks"]): number {
  const texts = blocks.flatMap((block) =>
    block.kind === "paragraph" || block.kind === "pullquote"
      ? block.runs.map((run) => run.text)
      : block.kind === "bullets"
        ? block.items.flat().map((run) => run.text)
        : block.kind === "table"
          ? [block.table.caption ?? "", ...block.table.rows.flat(2).map((run) => run.text)]
          : block.kind === "heading"
            ? [block.text]
            : [],
  );

  return texts.reduce((sum, text) => sum + (text.match(/\[needs input\]/g)?.length ?? 0), 0);
}
