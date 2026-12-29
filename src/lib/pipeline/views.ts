import type { EvidenceRow } from "@/lib/types";
import { extractUniqueJournals, type JournalEntity } from "@/lib/research/journals";
import { institutionKey } from "./affiliation";

/**
 * Pure, render-time views over the stored publication tables. Derived tables
 * (1-1, 1-2-1, 1-2-1-1, the funding-country list) are never stored: they are
 * recomputed from the source rows every time, so they can never drift.
 */

export interface PublicationRef {
  rowId: string;
  /** "Pub No." shown to the user: 1-based position in the publications table. */
  number: number;
  pmid: string;
  year: string;
  journal: string;
  title: string;
  evidenceItemIds: string[];
}

export function sortRows(rows: EvidenceRow[]): EvidenceRow[] {
  return [...rows].sort((a, b) => a.rowIndex - b.rowIndex);
}

/** Publications keyed by row id, numbered in table order. */
export function publicationIndex(publications: EvidenceRow[]): Map<string, PublicationRef> {
  const index = new Map<string, PublicationRef>();

  sortRows(publications).forEach((row, position) => {
    index.set(row.id, {
      rowId: row.id,
      number: position + 1,
      pmid: row.values.pmid?.trim() ?? "",
      year: row.values.year?.trim() ?? "",
      // Names saved before the cleaner kept PubMed qualifiers whole may end in "(Baltimore, Md".
      journal: (row.values.journal?.trim() ?? "").replace(/\s*\([^()]*$/, "").trim(),
      title: row.values.title?.trim() ?? "",
      evidenceItemIds: row.evidenceItemIds,
    });
  });

  return index;
}

/** Table 1-1: unique journals, in order of first appearance in Table 1. */
export function uniqueJournals(publications: EvidenceRow[]): JournalEntity[] {
  return extractUniqueJournals(sortRows(publications), "journal");
}

/** Comma-separated field ids the user still has to fill in for this row. */
export function needsInput(row: EvidenceRow): string[] {
  return (row.values.needs_input ?? "")
    .split(",")
    .map((value) => value.trim())
    .filter(Boolean);
}

export function isClientRow(row: EvidenceRow): boolean {
  return row.values.is_client === "yes";
}

/** Derived rows attached to a publication that still exists, in Pub No. order. */
export function attachedRows(
  rows: EvidenceRow[],
  pubs: Map<string, PublicationRef>,
): EvidenceRow[] {
  return rows
    .filter((row) => pubs.has(row.values.pub_row_id ?? ""))
    .sort((a, b) => {
      const pa = pubs.get(a.values.pub_row_id!)!.number;
      const pb = pubs.get(b.values.pub_row_id!)!.number;

      if (pa !== pb) {
        return pa - pb;
      }

      const posA = Number(a.values.position || Number.MAX_SAFE_INTEGER);
      const posB = Number(b.values.position || Number.MAX_SAFE_INTEGER);

      if (posA !== posB) {
        return posA - posB;
      }

      return a.rowIndex - b.rowIndex;
    });
}

/** Table 1-2: every collaborator (the petitioner's own rows are excluded). */
export function collaboratorRows(
  authorRows: EvidenceRow[],
  pubs: Map<string, PublicationRef>,
): EvidenceRow[] {
  return attachedRows(authorRows, pubs).filter((row) => !isClientRow(row));
}

/** Table 1-2-1: collaborators whose (confirmed) affiliation is in the USA. */
export function usCollaboratorRows(
  authorRows: EvidenceRow[],
  pubs: Map<string, PublicationRef>,
): EvidenceRow[] {
  return collaboratorRows(authorRows, pubs).filter(
    (row) => row.values.country?.trim() === "USA",
  );
}

/**
 * Table 1-2-1-1: the first row (lowest Pub No.) for each unique U.S.
 * institution. Rows without an institution are skipped.
 */
export function uniqueUsInstitutionRows(
  authorRows: EvidenceRow[],
  pubs: Map<string, PublicationRef>,
): EvidenceRow[] {
  const seen = new Set<string>();
  const unique: EvidenceRow[] = [];

  for (const row of usCollaboratorRows(authorRows, pubs)) {
    const key = institutionKey(row.values.affiliation ?? "");

    if (!key || seen.has(key)) {
      continue;
    }

    seen.add(key);
    unique.push(row);
  }

  return unique;
}

/** Table 1-3 rows in Pub No. order. */
export function grantRows(
  rows: EvidenceRow[],
  pubs: Map<string, PublicationRef>,
): EvidenceRow[] {
  return attachedRows(rows, pubs);
}

/** Unique, non-blank funding countries in order of first appearance. */
export function fundingCountries(
  rows: EvidenceRow[],
  pubs: Map<string, PublicationRef>,
): string[] {
  const seen = new Set<string>();
  const countries: string[] = [];

  for (const row of grantRows(rows, pubs)) {
    const country = row.values.country?.trim();

    if (!country || seen.has(country.toLowerCase())) {
      continue;
    }

    seen.add(country.toLowerCase());
    countries.push(country);
  }

  return countries;
}

// --- Journal rankings ----------------------------------------------------------

/** Position as a percentage of the category (rank / total x 100). */
export function rankingPercent(rank: number, total: number): number | null {
  if (!Number.isInteger(rank) || !Number.isInteger(total) || rank < 1 || total < 1 || rank > total) {
    return null;
  }

  return (rank / total) * 100;
}

/**
 * "3.15" — two decimals, as in the reference letter, rounded UP so a
 * "top X%" claim never overstates the ranking (3.141% prints as 3.15).
 */
export function formatPercent(percent: number): string {
  const rounded = Math.ceil(percent * 100 - 1e-9) / 100;

  return Math.max(rounded, 0.01).toFixed(2);
}

export function rankingNumbers(row: EvidenceRow): {
  rank: number;
  total: number;
  percent: number;
} | null {
  const rank = Number(row.values.rank);
  const total = Number(row.values.total);
  const percent = rankingPercent(rank, total);

  return percent === null ? null : { rank, total, percent };
}

/** A ranking row is filing-ready only with numbers, a category, a year and evidence. */
export function isRankingComplete(row: EvidenceRow): boolean {
  return (
    rankingNumbers(row) !== null &&
    Boolean(row.values.category?.trim()) &&
    /^\d{4}$/.test(row.values.year?.trim() ?? "") &&
    row.evidenceItemIds.length > 0
  );
}
