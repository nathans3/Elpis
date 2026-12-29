import { api } from "@/lib/api/client";
import { institutionKey } from "@/lib/pipeline/affiliation";
import type { DocPosition } from "@/lib/documents/read";
import type { EvidenceRow } from "@/lib/types";

/** Same position (employer and start year), for replacing a CV reading. */
export function positionKey(position: { employer?: string; start?: string }): string {
  return `${institutionKey(position.employer ?? "")}|${(position.start ?? "").slice(0, 4)}`;
}

/**
 * Store the CV's positions in the employment history (VI.A). Rows read from
 * an earlier CV are replaced; rows the user typed or corrected are kept and
 * never duplicated.
 */
export async function saveCvPositions(petitionId: string, positions: DocPosition[]): Promise<number> {
  if (positions.length === 0) return 0;

  const existing = (await api.listRows(petitionId, "records")).filter((row: EvidenceRow) => row.tableKey === "employment_history");
  const userKeys = new Set(existing.filter((row) => row.values.source !== "cv").map((row) => positionKey(row.values)));

  for (const row of existing.filter((entry) => entry.values.source === "cv")) {
    await api.deleteRow(petitionId, row.id);
  }

  let saved = 0;

  for (const position of positions) {
    if (!position.employer.trim() || userKeys.has(positionKey(position))) continue;

    await api.upsertRow(petitionId, {
      criterionKey: "records",
      tableKey: "employment_history",
      values: {
        employer: position.employer.trim(),
        title: position.title.trim(),
        start: position.start.trim(),
        end: position.current ? "" : position.end.trim(),
        country: position.country.trim(),
        current: position.current ? "yes" : "",
        source: "cv",
      },
      evidenceItemIds: [],
    });
    saved += 1;
  }

  return saved;
}
