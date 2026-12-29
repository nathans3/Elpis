import type { EvidenceRow } from "@/lib/types";
import { normalizeJournalName } from "@/lib/research/journals";
import { institutionKey } from "@/lib/pipeline/affiliation";
import { formatIssn, normalizeText } from "@/lib/pipeline/text";

/**
 * Keep the shared profiles in step with the intake tables:
 *  - one journal profile per journal the petitioner published in, reviewed
 *    for, or serves on the board of (roles say which);
 *  - one publisher profile per publisher named on a journal profile;
 *  - one institution profile for the employer.
 * Profiles are created automatically; the user fills in the facts. A profile
 * is only ever removed when the pipeline created it, nothing references it any
 * more, and the user has not added anything to it.
 */

export interface ProfileWrite {
  rowId?: string;
  tableKey: "journal_profiles" | "publisher_profiles" | "institutions";
  values: Record<string, string>;
}

export interface ProfilePlan {
  writes: ProfileWrite[];
  deletes: string[];
}

const JOURNAL_USER_FIELDS = [
  "publisher",
  "acceptance_rate",
  "acceptance_from_rejection",
  "acceptance_evidence",
  "gs_category",
  "gs_rank",
  "gs_evidence",
  "impact_factor",
];
const PUBLISHER_USER_FIELDS = ["reviewer_certificate"];
const INSTITUTION_USER_FIELDS = [
  "country",
  "carnegie",
  "carnegie_evidence",
  "world_ranking",
  "ranking_evidence",
];

function hasUserData(row: EvidenceRow, fields: string[]): boolean {
  return row.values.source === "user" || fields.some((field) => (row.values[field] ?? "").trim() !== "");
}

function sameValues(a: Record<string, string>, b: Record<string, string>): boolean {
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]);

  for (const key of keys) {
    if ((a[key] ?? "") !== (b[key] ?? "")) {
      return false;
    }
  }

  return true;
}

interface Wanted {
  key: string;
  name: string;
  roles: Set<string>;
}

function collect(
  wanted: Map<string, Wanted>,
  key: string,
  name: string,
  role: string,
): void {
  if (!key) {
    return;
  }

  const entry = wanted.get(key) ?? { key, name, roles: new Set<string>() };
  entry.roles.add(role);
  wanted.set(key, entry);
}

/** Sync one profile table to the wanted set. */
function syncTable(
  plan: ProfilePlan,
  tableKey: ProfileWrite["tableKey"],
  existing: EvidenceRow[],
  wanted: Map<string, Wanted>,
  keyField: string,
  nameField: string,
  userFields: string[],
  extra: (key: string, row: EvidenceRow | undefined) => Record<string, string> = () => ({}),
): void {
  const byKey = new Map(existing.map((row) => [row.values[keyField] ?? "", row]));

  for (const entry of wanted.values()) {
    const row = byKey.get(entry.key);
    const roles = [...entry.roles].sort().join(",");

    if (row) {
      const next = { ...row.values, roles, ...extra(entry.key, row) };

      if (!sameValues(row.values, next)) {
        plan.writes.push({ rowId: row.id, tableKey, values: next });
      }

      continue;
    }

    plan.writes.push({
      tableKey,
      values: {
        [nameField]: entry.name,
        [keyField]: entry.key,
        roles,
        source: "pipeline",
        ...extra(entry.key, undefined),
      },
    });
  }

  for (const row of existing) {
    const key = row.values[keyField] ?? "";

    if (wanted.has(key)) {
      continue;
    }

    if (row.values.source === "pipeline" && !hasUserData(row, userFields)) {
      plan.deletes.push(row.id);
    } else if ((row.values.roles ?? "") !== "") {
      plan.writes.push({ rowId: row.id, tableKey, values: { ...row.values, roles: "" } });
    }
  }
}

export function planProfiles(input: {
  rows: EvidenceRow[];
  employer: string;
  /** ISSNs confirmed by PubMed, keyed by normalized journal name. */
  issnsByJournal?: Record<string, string[]>;
}): ProfilePlan {
  const plan: ProfilePlan = { writes: [], deletes: [] };
  const byTable = (key: string) => input.rows.filter((row) => row.tableKey === key);

  // Journals ---------------------------------------------------------------------
  const journals = new Map<string, Wanted>();
  const sources: [string, string][] = [
    ["publications", "published"],
    ["manuscript_reviews", "reviewed"],
    ["editorial_boards", "board"],
  ];

  for (const [table, role] of sources) {
    for (const row of [...byTable(table)].sort((a, b) => a.rowIndex - b.rowIndex)) {
      const name = row.values.journal?.trim() ?? "";
      collect(journals, normalizeJournalName(name), name, role);
    }
  }

  syncTable(
    plan,
    "journal_profiles",
    byTable("journal_profiles"),
    journals,
    "journal_key",
    "journal",
    JOURNAL_USER_FIELDS,
    (key, row): Record<string, string> => {
      const issn = input.issnsByJournal?.[key]?.[0];

      return !row?.values.issn && issn ? { issn: formatIssn(issn) } : {};
    },
  );

  // Publishers (named on journal profiles, including ones written just now) --
  const publishers = new Map<string, Wanted>();
  const journalValues = [
    ...byTable("journal_profiles").map((row) => row.values),
    ...plan.writes.filter((write) => write.tableKey === "journal_profiles").map((write) => write.values),
  ];

  for (const values of journalValues) {
    const name = values.publisher?.trim() ?? "";

    if (name && (values.roles ?? "") !== "") {
      collect(publishers, normalizeText(name), name, "journal");
    }
  }

  syncTable(
    plan,
    "publisher_profiles",
    byTable("publisher_profiles"),
    publishers,
    "publisher_key",
    "publisher",
    PUBLISHER_USER_FIELDS,
  );

  // Institutions ------------------------------------------------------------------
  const institutions = new Map<string, Wanted>();
  const employer = input.employer.trim();
  collect(institutions, employer ? institutionKey(employer) : "", employer, "employer");

  // Comparison peers' institutions (VI.G: Carnegie Classification / QS rank).
  for (const peer of byTable("peers")) {
    const name = peer.values.institution?.trim() ?? "";
    collect(institutions, name ? institutionKey(name) : "", name, "peer");
  }

  syncTable(
    plan,
    "institutions",
    byTable("institutions"),
    institutions,
    "institution_key",
    "institution",
    INSTITUTION_USER_FIELDS,
  );

  return plan;
}
