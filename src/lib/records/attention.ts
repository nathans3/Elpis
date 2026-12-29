import type { EvidenceItem, EvidenceRow } from "@/lib/types";
import { PROFILE_INPUTS } from "@/lib/criteria/registry";
import { DOC_CHECKS_KEY, DOC_KIND_LABEL, readDocChecks } from "@/lib/documents/kinds";
import { REVIEW_KEY, reviewState } from "./review";
import { missingProfileFields } from "./status";

/**
 * What the petitioner still has to do in their record, each as one plain
 * instruction with a link to the exact place to do it. Shown as "Needs your
 * attention" on the petition overview and in Your record.
 */
export interface AttentionItem {
  key: string;
  text: string;
  href: string;
  action: string;
}

const TABLE_LABEL: Record<string, string> = {
  publications: "Publications",
  presentations: "Presentations",
  manuscript_reviews: "Manuscript reviews",
};

export function attentionItems(input: {
  base: string;
  rows: EvidenceRow[];
  inputs: Record<string, Record<string, string>>;
  evidence: EvidenceItem[];
  label: (key: string) => string;
}): AttentionItem[] {
  const { base, rows, inputs, evidence, label } = input;
  const items: AttentionItem[] = [];
  const records = inputs.records ?? {};

  const missing = missingProfileFields(records);

  if (missing.length > 0) {
    const names = missing.map((id) => label(PROFILE_INPUTS.find((field) => field.id === id)?.labelKey ?? id));
    items.push({
      key: "profile",
      text: `Fill in ${missing.length === 1 ? "1 required fact" : `${missing.length} required facts`} in About you: ${names.slice(0, 4).join(", ")}${names.length > 4 ? ` and ${names.length - 4} more` : ""}.`,
      href: `${base}/intake?step=profile`,
      action: "Fill in",
    });
  }

  for (const key of Object.keys(TABLE_LABEL)) {
    const tableRows = rows.filter((row) => row.tableKey === key);

    if (tableRows.length === 0) continue;

    const state = reviewState(inputs[REVIEW_KEY], key, tableRows, key === "publications" ? ["year", "journal", "title"] : []).state;

    if (state === "confirmed") continue;

    items.push({
      key: `review-${key}`,
      text:
        state === "needs_input"
          ? `Your ${TABLE_LABEL[key]} table has blank cells to fill in.`
          : state === "changed"
            ? `Your ${TABLE_LABEL[key]} table changed after you confirmed it. Read it through again.`
            : `Read through your ${TABLE_LABEL[key]} table and confirm it is right.`,
      href: `${base}/intake?step=${key}&stage=review`,
      action: state === "needs_input" ? "Fill in" : "Review",
    });
  }

  const active = new Map(evidence.filter((item) => item.deletedAt === null).map((item) => [item.id, item]));

  for (const [id, check] of Object.entries(readDocChecks(inputs[DOC_CHECKS_KEY]))) {
    const item = active.get(id);

    if (!item || check.match !== "no" || check.acknowledged || !check.expected) continue;

    items.push({
      key: `doc-${id}`,
      text: `“${item.title}” looks like ${DOC_KIND_LABEL[check.kind]}, not ${DOC_KIND_LABEL[check.expected]}. Replace it, or keep it if it is right.`,
      href: `${base}/record`,
      action: "Check",
    });
  }

  const noPdf = rows.filter((row) => row.tableKey === "publications" && row.evidenceItemIds.length === 0);

  if (noPdf.length > 0) {
    items.push({
      key: "papers-pdf",
      text: `${noPdf.length === 1 ? "1 paper has" : `${noPdf.length} papers have`} no PDF attached (no open-access copy could be downloaded). Upload the published PDF${noPdf.length === 1 ? "" : "s"}.`,
      href: `${base}/record#publications`,
      action: "Upload",
    });
  }

  const unconfirmedReviews = rows.filter(
    (row) => row.tableKey === "manuscript_reviews" && !(row.values.completion_pdf ?? "").trim() && row.evidenceItemIds.length === 0,
  );

  if (unconfirmedReviews.length > 0) {
    items.push({
      key: "reviews-pdf",
      text: `${unconfirmedReviews.length === 1 ? "1 manuscript review has" : `${unconfirmedReviews.length} manuscript reviews have`} no completion email attached. Upload the journal's “thank you for reviewing” email as a PDF for each.`,
      href: `${base}/intake?step=manuscript_reviews&stage=review`,
      action: "Upload",
    });
  }

  const letters = rows.filter((row) => row.tableKey === "recommendation_letters");

  if (!letters.some((row) => row.evidenceItemIds.length > 0)) {
    items.push({
      key: "letters",
      text: "Upload a recommendation letter when you have one: they make the petition much stronger.",
      href: `${base}/intake?step=profile`,
      action: "Upload",
    });
  }

  return items;
}
