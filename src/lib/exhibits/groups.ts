import type { EvidenceItem, EvidenceRow } from "@/lib/types";

/**
 * Which part of the petition each document belongs to, for the Evidence
 * library and the "Choose from library" list. Worked out from where the
 * record uses the document (most specific first), then from its tags.
 */

export const EVIDENCE_GROUPS = [
  { key: "profile", label: "About you (CV, employment, degree)" },
  { key: "letters", label: "Recommendation letters" },
  { key: "decisions", label: "Previous USCIS decisions" },
  { key: "publications", label: "Publications" },
  { key: "presentations", label: "Conference presentations" },
  { key: "reviews", label: "Manuscript reviews" },
  { key: "boards", label: "Editorial boards" },
  { key: "news", label: "News coverage" },
  { key: "about", label: "Journals and outlets (About pages)" },
  { key: "rankings", label: "Rankings and metrics" },
  { key: "other", label: "Other documents" },
] as const;

export type EvidenceGroup = (typeof EVIDENCE_GROUPS)[number]["key"];

const TABLE_GROUP: Record<string, EvidenceGroup> = {
  recommendation_letters: "letters",
  prior_petitions: "decisions",
  publications: "publications",
  presentations: "presentations",
  manuscript_reviews: "reviews",
  editorial_boards: "boards",
  media_coverage: "news",
  media_summaries: "news",
  journal_rankings: "rankings",
  publication_metrics: "rankings",
};

const TAG_GROUP: [RegExp, EvidenceGroup][] = [
  [/^records:(cv|employment_letter|degree_certificate)$/, "profile"],
  [/recommendation/, "letters"],
  [/prior_decision|prior_petitions/, "decisions"],
  [/presentations/, "presentations"],
  [/manuscript_reviews|review/, "reviews"],
  [/editorial_boards/, "boards"],
  [/^news:/, "news"],
  [/:about$|^quote:/, "about"],
  [/journal_rankings|^top_of_field/, "rankings"],
  [/^authorship$/, "publications"],
];

export function groupEvidence(
  evidence: EvidenceItem[],
  rows: EvidenceRow[],
  inputs: Record<string, Record<string, string>>,
): Map<string, EvidenceGroup> {
  const groups = new Map<string, EvidenceGroup>();
  const set = (id: string | undefined, group: EvidenceGroup) => {
    if (id && !groups.has(id)) groups.set(id, group);
  };
  const records = inputs.records ?? {};

  set(records.cv, "profile");
  set(records.employment_letter, "profile");
  set(records.degree_certificate, "profile");

  for (const row of rows) {
    const group = TABLE_GROUP[row.tableKey];

    if (group) row.evidenceItemIds.forEach((id) => set(id, group));

    if (row.tableKey === "quotes") set(row.values.source_evidence, "about");
    if (row.tableKey === "media_coverage") set(row.values.readership_evidence, "about");
    if (row.tableKey === "manuscript_reviews") {
      set(row.values.completion_pdf, "reviews");
      set(row.values.invitation_pdf, "reviews");
    }
  }

  for (const item of evidence) {
    if (groups.has(item.id)) continue;

    const match = TAG_GROUP.find(([pattern]) => item.criterionKeys.some((tag) => pattern.test(tag)));
    groups.set(item.id, match?.[1] ?? "other");
  }

  return groups;
}
