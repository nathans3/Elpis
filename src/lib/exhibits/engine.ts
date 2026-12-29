import type { DraftBlock, EvidenceItem, TextRun } from "@/lib/types";

/**
 * The exhibit engine derives sequential "Exhibit N" numbers. The letter numbers
 * exhibits by first citation (`exhibitMapFromCitations`); `buildExhibitMap`
 * (upload order) remains for evidence-only views. Numbers are never persisted on evidence items or baked
 * into narrative text; they are resolved here at render time. This is what makes
 * the citation manager behavior work: reorder / add / delete evidence and every
 * in-text citation, table cell, and index entry renumbers atomically.
 */

export interface ResolvedExhibit {
  evidenceItemId: string;
  number: number;
  title: string;
}

export interface ExhibitMap {
  /** Ordered list used to render the exhibit index. */
  ordered: ResolvedExhibit[];
  byId: Map<string, ResolvedExhibit>;
}

/**
 * Build the authoritative exhibit numbering for a petition.
 *
 * Deleted items (soft-deleted) are excluded and do not consume a number.
 * Numbering follows `orderIndex` ascending, with `id` as a stable tie-breaker
 * so the result is deterministic regardless of input array order.
 */
export function buildExhibitMap(items: EvidenceItem[]): ExhibitMap {
  const active = items
    .filter((item) => item.deletedAt === null)
    .sort((a, b) => {
      if (a.orderIndex !== b.orderIndex) {
        return a.orderIndex - b.orderIndex;
      }

      return a.id.localeCompare(b.id);
    });

  const ordered: ResolvedExhibit[] = active.map((item, index) => ({
    evidenceItemId: item.id,
    number: index + 1,
    title: item.title,
  }));

  const byId = new Map(ordered.map((exhibit) => [exhibit.evidenceItemId, exhibit]));

  return { ordered, byId };
}

/** An exhibit map from an already ordered exhibit list (e.g. the letter's index). */
export function exhibitMapOf(ordered: ResolvedExhibit[]): ExhibitMap {
  return { ordered, byId: new Map(ordered.map((exhibit) => [exhibit.evidenceItemId, exhibit])) };
}

/**
 * Number exhibits the way the reference letter does: in the order they are
 * first cited, reading the letter from the cover page to the appendices.
 * Evidence the letter never cites gets no number (and is not in the bundle).
 * Deleted evidence is never numbered, so a citation to it stays unresolved.
 */
export function exhibitMapFromCitations(blockLists: DraftBlock[][], items: EvidenceItem[]): ExhibitMap {
  const active = new Map(items.filter((item) => item.deletedAt === null).map((item) => [item.id, item]));
  const ordered: ResolvedExhibit[] = [];
  const seen = new Set<string>();

  const visit = (runs: TextRun[]) => {
    for (const run of runs) {
      for (const id of run.exhibitRef ?? []) {
        const item = active.get(id);

        if (item && !seen.has(id)) {
          seen.add(id);
          ordered.push({ evidenceItemId: id, number: ordered.length + 1, title: item.title });
        }
      }
    }
  };

  for (const blocks of blockLists) {
    for (const block of blocks) {
      switch (block.kind) {
        case "paragraph":
        case "pullquote":
          visit(block.runs);
          break;
        case "bullets":
          block.items.forEach(visit);
          break;
        case "table":
          block.table.rows.forEach((row) => row.forEach(visit));
          break;
        default:
          break;
      }
    }
  }

  return { ordered, byId: new Map(ordered.map((exhibit) => [exhibit.evidenceItemId, exhibit])) };
}

/**
 * Format a set of exhibit numbers as a citation label, collapsing consecutive
 * runs into ranges to match the reference petition style, e.g.:
 *   [5]            -> "Exhibit 5"
 *   [5, 6, 7]      -> "Exhibit 5-7"
 *   [5, 7]         -> "Exhibit 5, 7"
 *   [5, 6, 8, 9]   -> "Exhibit 5-6, 8-9"
 */
export function formatExhibitLabel(numbers: number[]): string {
  const unique = Array.from(new Set(numbers)).sort((a, b) => a - b);

  if (unique.length === 0) {
    return "";
  }

  const parts: string[] = [];
  let runStart = unique[0]!;
  let runEnd = unique[0]!;

  const flush = () => {
    if (runStart === runEnd) {
      parts.push(`${runStart}`);

      return;
    }

    if (runEnd === runStart + 1) {
      parts.push(`${runStart}, ${runEnd}`);

      return;
    }

    parts.push(`${runStart}-${runEnd}`);
  };

  for (let i = 1; i < unique.length; i += 1) {
    const value = unique[i]!;

    if (value === runEnd + 1) {
      runEnd = value;
      continue;
    }

    flush();
    runStart = value;
    runEnd = value;
  }

  flush();

  const label = parts.join(", ");
  const prefix = unique.length === 1 ? "Exhibit" : "Exhibits";

  return `${prefix} ${label}`;
}

export interface ResolveResult {
  label: string;
  /** Ids that could not be resolved (e.g. the evidence was deleted). */
  unresolvedIds: string[];
}

/**
 * Resolve a citation (list of evidence item ids) to a display label using the
 * given exhibit map. Unresolved ids are reported so callers can surface a
 * blocking "unresolved citation" warning before assembly.
 */
export function resolveCitation(
  evidenceItemIds: string[],
  map: ExhibitMap,
): ResolveResult {
  const numbers: number[] = [];
  const unresolvedIds: string[] = [];

  for (const id of evidenceItemIds) {
    const exhibit = map.byId.get(id);

    if (!exhibit) {
      unresolvedIds.push(id);
      continue;
    }

    numbers.push(exhibit.number);
  }

  return { label: formatExhibitLabel(numbers), unresolvedIds };
}

/**
 * Resolve every `exhibitRef` placeholder inside a run list into concrete text.
 * Runs without a placeholder are returned unchanged. Returns the resolved runs
 * plus any unresolved ids encountered, so the renderer can flag them.
 */
export function resolveRuns(
  runs: TextRun[],
  map: ExhibitMap,
): { runs: TextRun[]; unresolvedIds: string[] } {
  const unresolvedIds: string[] = [];

  const resolved = runs.map((run) => {
    if (!run.exhibitRef || run.exhibitRef.length === 0) {
      return run;
    }

    const { label, unresolvedIds: missing } = resolveCitation(run.exhibitRef, map);
    unresolvedIds.push(...missing);

    return { ...run, text: label || "[unresolved exhibit]" };
  });

  return { runs: resolved, unresolvedIds };
}

/**
 * Produce a normalized ordering after a move operation. Returns a new list of
 * `{ id, orderIndex }` with compact, gap-free indices, ready to persist.
 */
export function reorderEvidence(
  items: EvidenceItem[],
  moveId: string,
  toIndex: number,
): { id: string; orderIndex: number }[] {
  const active = items
    .filter((item) => item.deletedAt === null)
    .sort((a, b) => a.orderIndex - b.orderIndex);

  const fromIndex = active.findIndex((item) => item.id === moveId);

  if (fromIndex === -1) {
    return active.map((item, index) => ({ id: item.id, orderIndex: index }));
  }

  const clampedTo = Math.max(0, Math.min(toIndex, active.length - 1));
  const [moved] = active.splice(fromIndex, 1);
  active.splice(clampedTo, 0, moved!);

  return active.map((item, index) => ({ id: item.id, orderIndex: index }));
}
