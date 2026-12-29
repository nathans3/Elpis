import { normalizePmid } from "@/lib/validation/schemas";
import { normalizeJournalName } from "@/lib/research/journals";
import { institutionKey } from "./affiliation";
import { normalizeText } from "./text";
import { resolveCountry } from "./country";

/**
 * Normalize a row the user saved (intake, table editor). Derived-table rows
 * the user touches become user-owned so the pipeline never overwrites them,
 * and their "needs input" flags are recomputed from what is still blank.
 */

const TRACKED_BLANKS: Record<string, string[]> = {
  publication_authors: ["affiliation", "country"],
  publication_grants: ["agency", "country"],
};

export const DERIVED_TABLE_KEYS = ["publication_authors", "publication_grants"] as const;

export function normalizeUserRow(
  tableKey: string,
  values: Record<string, string>,
  evidenceItemIds: string[] = [],
): Record<string, string> {
  const next: Record<string, string> = {};

  for (const [key, value] of Object.entries(values)) {
    next[key] = typeof value === "string" ? value.trim() : value;
  }

  if ("pmid" in next && tableKey === "publications") {
    next.pmid = normalizePmid(next.pmid ?? "");
  }

  // Typed countries read the same as PubMed's ("United States" -> "USA").
  if ((tableKey === "publication_authors" || tableKey === "publication_grants") && next.country) {
    const resolved = resolveCountry(next.country);

    if (resolved.country) next.country = resolved.country;
  }

  // Rows saved before their PDF had its own field: the first PDF is it.
  if (tableKey === "manuscript_reviews" && !next.completion_pdf && evidenceItemIds[0]) {
    next.completion_pdf = evidenceItemIds[0];
  }

  if (tableKey === "presentations" && !next.presentation_pdf && evidenceItemIds[0]) {
    next.presentation_pdf = evidenceItemIds[0];
  }

  const tracked = TRACKED_BLANKS[tableKey];

  if (tracked) {
    const missing = tracked.filter((field) => !next[field]);
    next.source = "user";
    next.confidence = "user";
    next.needs_input = missing.join(",");
    next.note = missing.length > 0 ? next.note ?? "" : "";
  }

  if (tableKey === "journal_rankings") {
    next.source = "user";
  }

  // Shared-record profiles: keep the matching key in step with the name.
  if (tableKey === "journal_profiles" && next.journal) {
    next.journal_key = normalizeJournalName(next.journal);
    next.source = "user";
  }

  if (tableKey === "publisher_profiles" && next.publisher) {
    next.publisher_key = normalizeText(next.publisher);
    next.source = "user";
  }

  if (tableKey === "institutions" && next.institution) {
    next.institution_key = institutionKey(next.institution);
    next.source = "user";
  }

  if (tableKey === "quotes") {
    // Same key function as the profile the quote is about, so they match.
    next.subject_key =
      next.subject_type === "journal"
        ? normalizeJournalName(next.subject ?? "")
        : next.subject_type === "institution"
          ? institutionKey(next.subject ?? "")
          : normalizeText(next.subject ?? "");
    // Re-checked against the PDF on every save.
    next.verification = "pending";
    next.verification_note = "";
  }

  return next;
}
