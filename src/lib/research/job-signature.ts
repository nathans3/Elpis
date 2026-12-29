import { STANDARD_REFERENCES } from "@/lib/references/standard";
import type { AgentJob } from "./job-types";

/**
 * What each research job reads from the user's own data, as a short
 * fingerprint (pure; shared by the server and the browser). A job whose
 * fingerprint changed since its last run is re-run automatically, so results
 * stay current without the user waiting or pressing anything; unchanged
 * results are left alone.
 */

interface RowLike {
  tableKey: string;
  values: Record<string, string | undefined>;
  evidenceItemIds?: string[];
}

const sortedValues = (rows: RowLike[], table: string, fields: string[]) =>
  rows
    .filter((row) => row.tableKey === table)
    .map((row) => fields.map((field) => (row.values[field] ?? "").trim().toLowerCase()).join("~"))
    .sort()
    .join("|");

function hash(text: string): string {
  let value = 5381;

  for (let index = 0; index < text.length; index += 1) value = ((value << 5) + value + text.charCodeAt(index)) | 0;

  return (value >>> 0).toString(36);
}

export function jobSignature(job: AgentJob, rows: RowLike[], inputs: Record<string, Record<string, string> | undefined>): string {
  const pubs = sortedValues(rows, "publications", ["pmid", "journal", "year"]);
  const reviews = sortedValues(rows, "manuscript_reviews", ["journal", "year"]);
  const records = inputs.records ?? {};
  const parts: Record<AgentJob, string> = {
    decisions: [sortedValues(rows, "prior_petitions", []), rows.filter((row) => row.tableKey === "prior_petitions").flatMap((row) => row.evidenceItemIds ?? []).sort().join(","), records.prior_decision ?? ""].join("#"),
    journals: [pubs, sortedValues(rows, "editorial_boards", ["journal"])].join("#"),
    boards: sortedValues(rows, "editorial_boards", ["journal", "role"]),
    news: pubs,
    citations: pubs,
    conferences: sortedValues(rows, "presentations", ["conference", "year"]),
    reviewers: reviews,
    dimensions: pubs,
    nobel: [pubs, records.full_name ?? ""].join("#"),
    institutions: [records.employer ?? "", sortedValues(rows, "employment_history", ["employer", "country"]), sortedValues(rows, "peers", ["institution"])].join("#"),
    rates: pubs,
    scholar: [pubs, reviews].join("#"),
    peers: [pubs, records.full_name ?? ""].join("#"),
    letters: rows
      .filter((row) => row.tableKey === "recommendation_letters")
      .map((row) => (row.evidenceItemIds ?? []).join(","))
      .sort()
      .join("|"),
    // Fixed list: runs once, then again only when the list of references changes.
    references: STANDARD_REFERENCES.map((reference) => `${reference.id}@${reference.url}`).join("|"),
  };

  return hash(parts[job]);
}

/**
 * Whether the user has given a job anything to work on (e.g. the news job
 * needs papers; the boards job needs board memberships). A job with nothing
 * to work on finishes at once as "nothing to do" — it never asks for Claude.
 */
export function jobHasInputs(job: AgentJob, rows: RowLike[], inputs: Record<string, Record<string, string> | undefined>): boolean {
  const has = (table: string) => rows.some((row) => row.tableKey === table);
  const records = inputs.records ?? {};
  const papers = rows.some((row) => row.tableKey === "publications" && /^\d+$/.test((row.values.pmid ?? "").trim()));
  const anyPapers = has("publications");

  switch (job) {
    case "decisions":
      return rows.some((row) => row.tableKey === "prior_petitions" && (row.evidenceItemIds ?? []).length > 0) || Boolean((records.prior_decision ?? "").trim());
    case "journals":
      return anyPapers || has("editorial_boards");
    case "boards":
      return has("editorial_boards");
    case "conferences":
      return has("presentations");
    case "reviewers":
      return has("manuscript_reviews");
    case "institutions":
      return Boolean((records.employer ?? "").trim()) || has("employment_history") || has("peers");
    case "scholar":
      return anyPapers || has("manuscript_reviews");
    case "rates":
      return anyPapers;
    case "news":
    case "citations":
    case "dimensions":
    case "nobel":
    case "peers":
      return papers;
    case "references":
      return true;
    case "letters":
      return rows.some((row) => row.tableKey === "recommendation_letters" && (row.evidenceItemIds ?? []).length > 0);
  }
}
