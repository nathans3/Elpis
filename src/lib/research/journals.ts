import type { EvidenceRow } from "@/lib/types";

/**
 * Pure helpers for the journal-policy research agent.
 *
 * The reference petition researches each unique journal once. If a client
 * published many articles in the same journal, that journal is de-duplicated;
 * when the list is long, a representative, explainable subset is selected
 * (most frequently published journals first) rather than processing everything.
 */

export interface JournalEntity {
  name: string;
  /** Normalized key used for de-duplication. */
  key: string;
  /** How many rows referenced this journal. */
  frequency: number;
}

export function normalizeJournalName(name: string): string {
  return name
    .split(/\s+:\s+/)[0]!
    // A PubMed place qualifier cut off when saved: "Journal of Immunology (Baltimore, Md".
    .replace(/\s*\([^()]*$/, "")
    .toLowerCase()
    .replace(/^\s*the\s+/, "")
    .replace(/&/g, "and")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

/** De-duplicate journal names across rows, counting frequency. */
export function extractUniqueJournals(
  rows: EvidenceRow[],
  entityFieldId: string,
): JournalEntity[] {
  const byKey = new Map<string, JournalEntity>();

  for (const row of rows) {
    const raw = row.values[entityFieldId]?.trim();

    if (!raw) {
      continue;
    }

    const key = normalizeJournalName(raw);

    if (key.length === 0) {
      continue;
    }

    const existing = byKey.get(key);

    if (existing) {
      existing.frequency += 1;
      continue;
    }

    byKey.set(key, { name: raw.replace(/\s*\([^()]*$/, "").trim() || raw, key, frequency: 1 });
  }

  return Array.from(byKey.values());
}

/**
 * Select a representative subset when the number of unique journals exceeds the
 * limit. Ordering is deterministic and explainable: highest frequency first,
 * then alphabetical. Returns both the chosen set and the deferred remainder so
 * the UI can explain what was prioritized.
 */
export function selectRepresentative(
  journals: JournalEntity[],
  limit: number,
): { selected: JournalEntity[]; deferred: JournalEntity[] } {
  const ordered = [...journals].sort((a, b) => {
    if (a.frequency !== b.frequency) {
      return b.frequency - a.frequency;
    }

    return a.name.localeCompare(b.name);
  });

  if (limit <= 0 || ordered.length <= limit) {
    return { selected: ordered, deferred: [] };
  }

  return {
    selected: ordered.slice(0, limit),
    deferred: ordered.slice(limit),
  };
}
