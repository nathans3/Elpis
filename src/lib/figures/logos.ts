import type { EvidenceRow } from "@/lib/types";
import { institutionKey } from "@/lib/pipeline/affiliation";
import { normalizeJournalName } from "@/lib/research/journals";

/**
 * Logos shown beside paragraphs (as in the reference letter), worked out from
 * the record: which organizations the letter actually features, and where
 * each logo is stored. Pure: no network here (see logo-lookup.ts).
 */

export type LogoTarget =
  | { type: "input"; criterionKey: string; field: string }
  | { type: "row"; rowId: string; field: string };

export interface LogoSlot {
  /** Stable key, e.g. "uscis", "journal:<key>", "outlet:<row>". */
  key: string;
  /** Organization whose logo is shown. */
  name: string;
  /** Where it appears in the letter. */
  usedFor: string;
  target: LogoTarget;
  /** Current storage path, or "". */
  current: string;
}

export const USCIS_NAME = "United States Citizenship and Immigration Services";

export function logoSlots(rows: EvidenceRow[], inputs: Record<string, Record<string, string>>): LogoSlot[] {
  const records = inputs.records ?? {};
  const byTable = (key: string) => rows.filter((row) => row.tableKey === key).sort((a, b) => a.rowIndex - b.rowIndex);
  const slots: LogoSlot[] = [];

  // Shown beside prior-decision quotes (II.C, III.C, IV.A3) and the NIW approval.
  if (
    (records.prior_decision ?? "").trim() ||
    (inputs.prospective_benefit?.niw_approval ?? "").trim() ||
    byTable("prior_findings").length > 0
  ) {
    slots.push({
      key: "uscis",
      name: USCIS_NAME,
      usedFor: "Prior USCIS findings and the NIW approval",
      target: { type: "input", criterionKey: "records", field: "uscis_logo" },
      current: records.uscis_logo?.trim() ?? "",
    });
  }

  const boardKeys = new Set(byTable("editorial_boards").map((row) => normalizeJournalName(row.values.journal ?? "")));

  for (const profile of byTable("journal_profiles")) {
    if (boardKeys.has(profile.values.journal_key ?? "")) {
      slots.push({
        key: `journal:${profile.values.journal_key}`,
        name: profile.values.journal?.trim() ?? "",
        usedFor: "Editorial-board example",
        target: { type: "row", rowId: profile.id, field: "logo" },
        current: profile.values.logo?.trim() ?? "",
      });
    }
  }

  const outlets = new Set<string>();

  for (const row of byTable("media_coverage")) {
    const outlet = row.values.outlet?.trim() ?? "";
    const shown = (row.values.novelty_quote ?? "").trim() || row.values.featured === "yes";

    if (outlet && shown && !outlets.has(outlet.toLowerCase())) {
      outlets.add(outlet.toLowerCase());
      slots.push({
        key: `outlet:${row.id}`,
        name: outlet,
        usedFor: "News coverage example",
        target: { type: "row", rowId: row.id, field: "outlet_logo" },
        current: row.values.outlet_logo?.trim() ?? "",
      });
    }
  }


  const employer = records.employer?.trim();
  const employerProfile = employer
    ? byTable("institutions").find((row) => row.values.institution_key === institutionKey(employer))
    : undefined;

  if (employer && employerProfile) {
    slots.push({
      key: "employer",
      name: employer,
      usedFor: "Employment with a leading institution",
      target: { type: "row", rowId: employerProfile.id, field: "logo" },
      current: employerProfile.values.logo?.trim() ?? "",
    });
  }

  return slots;
}

/**
 * Names compared for an exact match: case, punctuation, "the", "&"/"and" and
 * "U.S."/"United States" do not matter; anything else does.
 */
export function sameOrganization(a: string, b: string): boolean {
  const norm = (value: string) =>
    value
      .toLowerCase()
      .replace(/\bu\.\s?s\.(?=\s|$)/g, "united states")
      .replace(/&/g, " and ")
      .replace(/[^\p{L}\p{N}]+/gu, " ")
      .replace(/\bthe\b/g, " ")
      .replace(/\s+/g, " ")
      .trim();

  return norm(a) !== "" && norm(a) === norm(b);
}
