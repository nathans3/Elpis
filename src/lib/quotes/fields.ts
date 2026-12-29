import type { EvidenceRow } from "@/lib/types";
import type { TableFieldSchema, TableSchema } from "@/lib/criteria/schema";
import { getTableSchema } from "@/lib/criteria/registry";

/**
 * Quote-bearing fields across all record tables. A quote lives either in the
 * quotation registry ("quotes" table) or in a field declared with `quote`
 * (e.g. a media article's novelty quote, a prior USCIS finding).
 */

export function verificationKey(fieldId: string): string {
  return `${fieldId}_verification`;
}

export function verificationNoteKey(fieldId: string): string {
  return `${fieldId}_verification_note`;
}

export function quoteFieldsOf(schema: TableSchema | undefined): TableFieldSchema[] {
  return (schema?.fields ?? []).filter((field) => field.quote);
}

/** The evidence item a quote field must be checked against (or ""). */
export function quoteSourceEvidenceId(
  field: TableFieldSchema,
  values: Record<string, string>,
  rowEvidenceIds: string[],
  recordInputs: Record<string, string> | undefined,
): string {
  const source = field.quote?.source;

  if (!source) {
    return "";
  }

  switch (source.kind) {
    case "row":
      return rowEvidenceIds[0] ?? "";
    case "field":
      return values[source.fieldId] ?? "";
    case "prior_decision":
      // The decision the finding was read from, else the first decision.
      return values.decision_evidence || recordInputs?.prior_decision || "";
  }
}

export interface RegisteredQuote {
  text: string;
  verification: string;
}

/** Every quote the user registered anywhere, with its verification state. */
export function collectRegisteredQuotes(rows: EvidenceRow[]): RegisteredQuote[] {
  const quotes: RegisteredQuote[] = [];

  for (const row of rows) {
    if (row.tableKey === "quotes") {
      if (row.values.quote) {
        quotes.push({ text: row.values.quote, verification: row.values.verification ?? "pending" });
      }

      continue;
    }

    for (const field of quoteFieldsOf(getTableSchema(row.criterionKey, row.tableKey))) {
      const text = row.values[field.id]?.trim();

      if (text) {
        quotes.push({ text, verification: row.values[verificationKey(field.id)] ?? "pending" });
      }
    }
  }

  return quotes;
}

/**
 * Titles and headlines from the user's own records. Printed in quotation
 * marks (a poster title, an article headline) but they are facts the user
 * entered, not quotations of evidence.
 */
const TITLE_FIELDS: Record<string, string[]> = {
  publications: ["title"],
  presentations: ["abstract_title"],
  manuscript_reviews: ["manuscript_title"],
  media_coverage: ["headline"],
  selective_recognitions: ["keyword"],
};

export function collectRecordTitles(rows: EvidenceRow[]): string[] {
  const titles: string[] = [];

  for (const row of rows) {
    for (const field of TITLE_FIELDS[row.tableKey] ?? []) {
      const value = row.values[field]?.trim();

      if (value) {
        titles.push(value);
      }
    }
  }

  return titles;
}
