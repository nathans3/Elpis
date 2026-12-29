import type { EvidenceRow } from "@/lib/types";
import { validateRow } from "@/lib/validation/schemas";
import { getCriterion, tableOwnerKey } from "./registry";
import type { TableSchema } from "./schema";

export interface CompletionInput {
  criterionKey: string;
  inputs: Record<string, string>;
  /** Rows grouped by table key (include shared intake tables). */
  rowsByTable: Record<string, EvidenceRow[]>;
}

export interface RequirementStatus {
  id: string;
  labelKey: string;
  satisfied: boolean;
  /** Optional and nothing entered yet: not missing, but not done either. */
  optionalEmpty?: boolean;
}

export interface CompletionResult {
  complete: boolean;
  requirements: RequirementStatus[];
}

function tablesFor(criterionKey: string): TableSchema[] {
  const criterion = getCriterion(criterionKey);

  if (!criterion) {
    return [];
  }

  return [
    ...criterion.tables,
    ...(criterion.sharedTables ?? []).map((entry) => entry.table),
  ];
}

/**
 * Group petition rows the way a criterion agent sees them: owned tables plus
 * shared intake tables (publications, presentations, reviews).
 */
export function rowsForCriterion(
  criterionKey: string,
  allRows: EvidenceRow[],
): Record<string, EvidenceRow[]> {
  const criterion = getCriterion(criterionKey);
  const grouped: Record<string, EvidenceRow[]> = {};

  if (!criterion) {
    return grouped;
  }

  const consider = [
    ...criterion.tables.map((table) => ({
      table,
      owner: criterionKey,
    })),
    ...(criterion.sharedTables ?? []).map((entry) => ({
      table: entry.table,
      owner: entry.sourceCriterionKey,
    })),
  ];

  for (const entry of consider) {
    grouped[entry.table.key] = allRows
      .filter((row) => row.tableKey === entry.table.key)
      .sort((a, b) => a.rowIndex - b.rowIndex);
  }

  return grouped;
}

/**
 * Determine whether a criterion has all required inputs so its agent task can
 * be marked complete. Agent runs are still allowed when incomplete.
 */
export function evaluateCompletion(input: CompletionInput): CompletionResult {
  const criterion = getCriterion(input.criterionKey);

  if (!criterion) {
    return { complete: false, requirements: [] };
  }

  const requirements: RequirementStatus[] = [];

  for (const field of criterion.inputs) {
    if (!field.required) {
      continue;
    }

    const value = input.inputs[field.id]?.trim() ?? "";
    requirements.push({
      id: `input:${field.id}`,
      labelKey: field.labelKey,
      satisfied: value.length > 0,
    });
  }

  for (const table of tablesFor(input.criterionKey)) {
    // Internal tables are Elpis's own working data, not something to fill in.
    if (table.internal) continue;

    const rows = input.rowsByTable[table.key] ?? [];
    const meetsMinRows = rows.length >= table.minRows;
    const owner = tableOwnerKey(input.criterionKey, table.key);

    const allRowsValid = rows.every(
      (row) =>
        validateRow(owner, table.key, row.values, row.evidenceItemIds).ok,
    );

    requirements.push({
      id: `table:${table.key}`,
      labelKey: table.captionKey,
      satisfied: meetsMinRows && allRowsValid,
      ...(table.minRows === 0 && rows.length === 0 ? { optionalEmpty: true } : {}),
    });
  }

  const complete = requirements.every((req) => req.satisfied);

  return { complete, requirements };
}
