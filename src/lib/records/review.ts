import type { EvidenceRow } from "@/lib/types";

/**
 * "I read this table and it is right": a per-table confirmation, stored in
 * criterion_inputs under REVIEW_KEY as { <tableKey>: "<ISO date>|<hash>" }.
 *
 * The hash covers every row's visible content and evidence, so any later
 * change (an edit, a deleted row, a pipeline re-run that rewrites rows)
 * makes the table "changed since you confirmed it" again.
 */
export const REVIEW_KEY = "review";

/** Bookkeeping fields that do not change what the user confirmed. */
const IGNORED = new Set(["verification", "verification_note", "metrics_as_of", "candidates", "slot", "equal_contrib", "author_count", "fulltext"]);

/** Small, stable string hash (FNV-1a); not for security. */
function fnv1a(text: string): string {
  let hash = 0x811c9dc5;

  for (let index = 0; index < text.length; index += 1) {
    hash ^= text.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193);
  }

  return (hash >>> 0).toString(36);
}

export function tableHash(rows: EvidenceRow[]): string {
  const canonical = [...rows]
    .sort((a, b) => a.id.localeCompare(b.id))
    .map((row) => {
      const values = Object.keys(row.values)
        .filter((key) => !IGNORED.has(key))
        .sort()
        .map((key) => `${key}=${row.values[key] ?? ""}`)
        .join("\u0001");

      return `${row.id}\u0002${values}\u0002${[...row.evidenceItemIds].sort().join(",")}`;
    })
    .join("\u0003");

  return fnv1a(canonical);
}

export type ReviewState =
  | { state: "empty" }
  | { state: "needs_input"; count: number }
  | { state: "not_reviewed" }
  | { state: "changed"; confirmedAt: string }
  | { state: "confirmed"; confirmedAt: string };

/** Fields of a row that still need the user: flagged by Elpis or required and blank. */
export function blankFields(row: EvidenceRow, required: string[] = []): string[] {
  const flagged = (row.values.needs_input ?? "")
    .split(",")
    .map((field) => field.trim())
    .filter(Boolean)
    .filter((field) => !(row.values[field] ?? "").trim());
  const missing = required.filter((field) => !(row.values[field] ?? "").trim());

  return [...new Set([...flagged, ...missing])];
}

export function reviewState(
  review: Record<string, string> | undefined,
  tableKey: string,
  rows: EvidenceRow[],
  required: string[] = [],
): ReviewState {
  if (rows.length === 0) {
    return { state: "empty" };
  }

  const count = rows.filter((row) => blankFields(row, required).length > 0).length;

  if (count > 0) {
    return { state: "needs_input", count };
  }

  const stored = review?.[tableKey];

  if (!stored) {
    return { state: "not_reviewed" };
  }

  const [confirmedAt = "", hash = ""] = stored.split("|");

  return hash === tableHash(rows) ? { state: "confirmed", confirmedAt } : { state: "changed", confirmedAt };
}

/** The value to store when the user confirms a table now. */
export function confirmationValue(rows: EvidenceRow[], now = new Date()): string {
  return `${now.toISOString()}|${tableHash(rows)}`;
}
