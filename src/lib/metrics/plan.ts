import type { EvidenceRow } from "@/lib/types";
import { isPmid, normalizePmid } from "@/lib/validation/schemas";
import { sortRows } from "@/lib/pipeline/views";
import type { IciteRecord, S2Record } from "./providers";

/**
 * Keep publication_metrics (one row per publication) and nobel_papers in step
 * with iCite / Semantic Scholar. Pure. Rows the user marked "Matches my
 * printout" (locked) are never changed; FCR fields are always the user's.
 */

export interface MetricsWrite {
  rowId?: string;
  tableKey: "publication_metrics" | "nobel_papers";
  values: Record<string, string>;
}

export interface MetricsPlan {
  writes: MetricsWrite[];
  deletes: string[];
}

/** RCR with two decimals, as iCite displays it. */
export function formatRcr(value: number): string {
  return value.toFixed(2);
}

function changed(a: Record<string, string>, b: Record<string, string>): boolean {
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]);

  return [...keys].some((key) => (a[key] ?? "") !== (b[key] ?? ""));
}

export function planMetrics(input: {
  publications: EvidenceRow[];
  metricRows: EvidenceRow[];
  nobelRows: EvidenceRow[];
  /** null = the service could not be reached (keep existing values). */
  icite: Map<string, IciteRecord> | null;
  s2: Map<string, S2Record> | null;
  today: string;
  /**
   * Publications whose PMID was confirmed to be this paper (title and year
   * match PubMed). Others get no fetched metrics: a mistyped PMID would
   * otherwise give the paper someone else's citations. Omit to trust all.
   */
  confirmedPubIds?: Set<string>;
}): MetricsPlan {
  const plan: MetricsPlan = { writes: [], deletes: [] };
  const pubIds = new Set(input.publications.map((row) => row.id));
  const byPub = new Map<string, EvidenceRow>();

  for (const row of input.metricRows) {
    const pubId = row.values.pub_row_id ?? "";

    if (!pubIds.has(pubId) || byPub.has(pubId)) {
      plan.deletes.push(row.id);
      continue;
    }

    byPub.set(pubId, row);
  }

  for (const pub of sortRows(input.publications)) {
    const existing = byPub.get(pub.id);
    const values: Record<string, string> = { ...(existing?.values ?? {}), pub_row_id: pub.id };

    if (existing?.values.locked === "yes") {
      continue;
    }

    const pmid = normalizePmid(pub.values.pmid ?? "");
    let fetched = false;

    const confirmed = !input.confirmedPubIds || input.confirmedPubIds.has(pub.id);

    if (isPmid(pmid) && confirmed) {
      const ic = input.icite?.get(pmid);
      const s2 = input.s2?.get(pmid);

      if (ic) {
        values.rcr = ic.rcr === null ? "" : formatRcr(ic.rcr);
        values.citations = ic.citations === null ? "" : String(ic.citations);
        fetched = true;
      }

      if (s2) {
        values.influential = s2.influential === null ? "" : String(s2.influential);
        fetched = true;
      }
    }

    if (fetched) {
      values.metrics_as_of = input.today;
      values.source = "auto";
    }

    if (!existing) {
      plan.writes.push({ tableKey: "publication_metrics", values: { source: "auto", ...values } });
    } else if (changed(existing.values, values)) {
      plan.writes.push({ rowId: existing.id, tableKey: "publication_metrics", values });
    }
  }

  for (const row of input.nobelRows) {
    if (row.values.locked === "yes") {
      continue;
    }

    const ic = input.icite?.get(normalizePmid(row.values.pmid ?? ""));

    if (!ic) {
      continue;
    }

    const values = {
      ...row.values,
      citations: ic.citations === null ? "" : String(ic.citations),
      rcr: ic.rcr === null ? "" : formatRcr(ic.rcr),
      journal: row.values.journal?.trim() || ic.journal,
      source: "auto",
    };

    if (changed(row.values, values)) {
      plan.writes.push({ rowId: row.id, tableKey: "nobel_papers", values });
    }
  }

  return plan;
}
