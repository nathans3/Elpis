import { z } from "zod";
import { getTableSchema } from "@/lib/criteria/registry";

/**
 * Zod schemas validate all external input at the API boundary. Criterion-aware
 * validators are derived dynamically from the criterion registry so new tables
 * and fields are validated without extra code.
 */

export const createPetitionSchema = z.object({
  title: z.string().min(1).max(200),
  locale: z.literal("en").default("en"),
});

export const renameEvidenceSchema = z.object({
  evidenceItemId: z.string().uuid(),
  title: z.string().min(1).max(300),
});

export const reorderEvidenceSchema = z.object({
  evidenceItemId: z.string().uuid(),
  toIndex: z.number().int().min(0),
});

export const linkEvidenceSchema = z.object({
  evidenceItemId: z.string().uuid(),
  criterionKeys: z.array(z.string().min(1)).max(20),
});

const fieldValueSchema = z.string().max(4000);

export const upsertRowSchema = z.object({
  criterionKey: z.string().min(1),
  tableKey: z.string().min(1),
  rowId: z.string().uuid().optional(),
  values: z.record(fieldValueSchema),
  evidenceItemIds: z.array(z.string().uuid()).max(50),
});

/**
 * Validate that a row satisfies its table schema (required fields present,
 * years look like years, minimum evidence links met). Returns human-readable
 * error keys rather than throwing, so the UI can highlight fields.
 */
const LEGACY_FIRST_PDF: Record<string, string> = {
  manuscript_reviews: "completion_pdf",
  presentations: "presentation_pdf",
};

export function validateRow(
  criterionKey: string,
  tableKey: string,
  values: Record<string, string>,
  evidenceItemIds: string[],
  /** Saving: a required PDF may be added later (completeness still counts it). */
  options: { pdfsOptional?: boolean } = {},
): { ok: boolean; errors: string[] } {
  const table = getTableSchema(criterionKey, tableKey);

  if (!table) {
    return { ok: false, errors: ["unknown_table"] };
  }

  const errors: string[] = [];

  for (const field of table.fields) {
    const raw = values[field.id]?.trim() ?? "";

    // Rows saved before their required PDF had its own field (reviews'
    // completion email, presentations' evidence): their first PDF is it.
    if (!raw && LEGACY_FIRST_PDF[table.key] === field.id && evidenceItemIds.length > 0) {
      continue;
    }

    if (field.required && raw.length === 0) {
      if (options.pdfsOptional && field.type === "evidence") continue;

      errors.push(`required:${field.id}`);
      continue;
    }

    if (raw.length === 0) {
      continue;
    }

    if (field.type === "year" && !/^(19|20)\d{2}$/.test(raw)) {
      errors.push(`invalid_year:${field.id}`);
    }

    if (field.type === "number" && Number.isNaN(Number(raw))) {
      errors.push(`invalid_number:${field.id}`);
    }

    if (field.type === "url" && !isHttpUrl(raw)) {
      errors.push(`invalid_url:${field.id}`);
    }

    if (field.type === "pmid" && !isPmid(raw)) {
      errors.push(`invalid_pmid:${field.id}`);
    }

    const fieldError = validateFieldValue(field, raw);

    if (fieldError) {
      errors.push(`${fieldError}:${field.id}`);
    }
  }

  if (evidenceItemIds.length < table.evidenceRule.minPerRow) {
    errors.push("missing_evidence");
  }

  return { ok: errors.length === 0, errors };
}

/**
 * Type checks shared by table rows and free-form inputs. Returns an error code
 * or null. (Required-ness is checked by the caller.)
 */
export function validateFieldValue(
  field: { type: string; options?: { value: string }[] },
  raw: string,
): string | null {
  if (raw.length === 0) {
    return null;
  }

  switch (field.type) {
    case "select":
      return field.options && !field.options.some((option) => option.value === raw)
        ? "invalid_option"
        : null;
    case "boolean":
      return raw === "yes" ? null : "invalid_boolean";
    case "date":
      return isIsoDate(raw) ? null : "invalid_date";
    case "email":
      return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(raw) ? null : "invalid_email";
    case "evidence":
    case "publication":
      return /^[0-9a-f-]{36}$/i.test(raw) ? null : "invalid_reference";
    case "image":
      return /^[0-9a-zA-Z-]+\/figures\/[0-9a-f]{64}\.(png|jpg)$/.test(raw) ? null : "invalid_image";
    default:
      return null;
  }
}

export function isIsoDate(value: string): boolean {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);

  if (!match) {
    return false;
  }

  const date = new Date(`${value}T00:00:00Z`);

  return (
    !Number.isNaN(date.getTime()) &&
    date.getUTCFullYear() === Number(match[1]) &&
    date.getUTCMonth() + 1 === Number(match[2]) &&
    date.getUTCDate() === Number(match[3])
  );
}

/** A PubMed identifier is 1-9 digits (after any "PMID:" prefix is removed). */
export function isPmid(value: string): boolean {
  return /^[1-9]\d{0,8}$/.test(value);
}

/** Accept "PMID: 12345678", "pmid12345678" or "12345678"; return the digits. */
export function normalizePmid(value: string): string {
  return value.trim().replace(/^pmid\s*:?\s*/i, "").trim();
}

export function isHttpUrl(value: string): boolean {
  try {
    const url = new URL(value);

    return url.protocol === "http:" || url.protocol === "https:";
  } catch {
    return false;
  }
}
