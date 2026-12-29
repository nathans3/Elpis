import type { EvidenceItem, EvidenceRow } from "@/lib/types";
import type { ApplicantRecord } from "@/lib/records/profile";

/** Applicant profile facts reused across sections. */
export interface ApplicantProfile {
  fullName: string;
  field: string;
  employer: string | null;
  jobTitle: string | null;
  /** Full shared-record profile, when available. */
  record?: ApplicantRecord;
}

/** Free-form input values for a criterion, keyed by input field id. */
export type CriterionInputs = Record<string, string>;

/** Everything a criterion agent needs to draft its section, already grounded. */
export interface DraftInput {
  criterionKey: string;
  profile: ApplicantProfile;
  inputs: CriterionInputs;
  /** Rows grouped by table key. */
  rowsByTable: Record<string, EvidenceRow[]>;
  /** All active evidence for the petition (for exhibit resolution). */
  evidence: EvidenceItem[];
  /** Templates push "needs your input" warnings here while drafting. */
  warnings?: import("@/lib/types").DraftWarning[];
}

export const GENERATOR_VERSION = "2026.09-agents.1";

/** Build a lookup of rows keyed by table for a set of rows. */
export function groupRowsByTable(
  rows: EvidenceRow[],
): Record<string, EvidenceRow[]> {
  const grouped: Record<string, EvidenceRow[]> = {};

  for (const row of rows) {
    const bucket = grouped[row.tableKey] ?? [];
    bucket.push(row);
    grouped[row.tableKey] = bucket;
  }

  for (const key of Object.keys(grouped)) {
    grouped[key]!.sort((a, b) => a.rowIndex - b.rowIndex);
  }

  return grouped;
}
