import type { EvidenceRow } from "@/lib/types";
import {
  categoryRankingUrl,
  chooseBestRanking,
  journalSearchUrl,
  pageForRank,
  type RankingCandidate,
} from "./scimago";
import { formatIssn } from "./text";

/**
 * Pure bookkeeping for journal ranking rows. A row stores every category that
 * was checked (`candidates`, JSON) and mirrors the best valid one into its
 * visible fields. Evidence is per candidate, so the attached PDF always shows
 * the very category the petition cites.
 */

/** Evidence tag for printed ranking pages (criterion:input convention). */
export const RANKING_EVIDENCE_TAG = "top_of_field:journal_rankings";

/** "needs_printout": the rank is known, only the printed Scimago page is missing. */
export type RankingStatus = "ok" | "needs_printout" | "blocked" | "not_found" | "needs_input" | "pending";

export function readCandidates(row: Pick<EvidenceRow, "values"> | null): RankingCandidate[] {
  if (!row?.values.candidates) {
    return [];
  }

  try {
    const parsed = JSON.parse(row.values.candidates) as unknown;

    return Array.isArray(parsed) ? (parsed as RankingCandidate[]) : [];
  } catch {
    return [];
  }
}

/** Replace any candidate for the same category + year, then add. */
export function mergeCandidate(
  existing: RankingCandidate[],
  next: RankingCandidate,
): RankingCandidate[] {
  const key = (c: RankingCandidate) => `${c.category.trim().toLowerCase()}|${c.year}`;
  const previous = existing.find((c) => key(c) === key(next));
  const merged: RankingCandidate = {
    ...next,
    // Keep an attached PDF when the same category/year is re-uploaded with
    // identical numbers.
    evidenceItemId:
      next.evidenceItemId ??
      (previous && previous.rank === next.rank && previous.total === next.total
        ? previous.evidenceItemId
        : undefined),
  };

  return [...existing.filter((c) => key(c) !== key(next)), merged];
}

export interface RankingRowState {
  values: Record<string, string>;
  evidenceItemIds: string[];
}

/**
 * Recompute the visible ranking fields from the candidates. `fallback`
 * status/note apply only when no valid candidate exists.
 */
export function applyCandidates(
  base: Record<string, string>,
  candidates: RankingCandidate[],
  discipline: string,
  fallback: { status: RankingStatus; note?: string; url?: string } = { status: "needs_input" },
): RankingRowState {
  const best = chooseBestRanking(candidates, discipline);
  const searchUrl = journalSearchUrl({ issn: base.issn, name: base.journal });
  const values: Record<string, string> = {
    ...base,
    candidates: JSON.stringify(candidates),
  };

  if (!best) {
    return {
      values: {
        ...values,
        category: "",
        area: "",
        year: "",
        rank: "",
        total: "",
        method: candidates[0]?.method ?? base.method ?? "auto",
        scimago_url: fallback.url ?? searchUrl,
        status: fallback.status,
        note: fallback.note ?? "",
      },
      evidenceItemIds: [],
    };
  }

  const url =
    best.url ??
    (best.categoryId
      ? categoryRankingUrl(best.categoryId, { year: best.year, page: pageForRank(best.rank) })
      : searchUrl);
  const hasEvidence = Boolean(best.evidenceItemId);
  const warnings = best.warnings ?? [];

  return {
    values: {
      ...values,
      category: best.category,
      area: best.area ?? "",
      year: best.year,
      rank: String(best.rank),
      total: String(best.total),
      method: best.method,
      scimago_url: url,
      status: hasEvidence ? "ok" : "needs_printout",
      note: hasEvidence
        ? warnings.includes("mixed_source_types")
          ? "The uploaded list mixes journals with other source types; make sure the printed page shows the same list."
          : ""
        : `Upload the printed Scimago page for "${best.category}" (${best.year}) showing rank ${best.rank} of ${best.total}.`,
    },
    evidenceItemIds: hasEvidence ? [best.evidenceItemId!] : [],
  };
}

/** Initial values for a journal that has no ranking row yet. */
export function newRankingValues(journal: {
  key: string;
  name: string;
  issns: string[];
}): Record<string, string> {
  const issn = journal.issns[0] ? formatIssn(journal.issns[0]) : "";

  return {
    journal: journal.name,
    journal_key: journal.key,
    issn,
    category: "",
    area: "",
    year: "",
    rank: "",
    total: "",
    scimago_url: journalSearchUrl({ issn, name: journal.name }),
    method: "auto",
    status: "pending",
    candidates: "[]",
    source: "pipeline",
    note: "",
  };
}
