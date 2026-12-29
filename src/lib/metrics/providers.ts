/**
 * Free scholarly-metrics APIs, keyed by PubMed ID:
 *  - NIH iCite: Relative Citation Ratio and citation count
 *  - Semantic Scholar: highly influential citation count
 * Each fetcher throws when the service cannot be reached, so the caller can
 * keep the existing values instead of erasing them.
 */

export interface IciteRecord {
  pmid: string;
  rcr: number | null;
  citations: number | null;
  journal: string;
  year: number | null;
}

export interface S2Record {
  pmid: string;
  influential: number | null;
  citations: number | null;
}

export type IciteFetcher = (pmids: string[]) => Promise<Map<string, IciteRecord>>;
export type S2Fetcher = (pmids: string[]) => Promise<Map<string, S2Record>>;

class PermanentError extends Error {}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function fetchWithRetry(url: string, init: RequestInit = {}): Promise<Response> {
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 20_000);

    try {
      const response = await fetch(url, { ...init, signal: controller.signal, cache: "no-store" });

      if (response.ok) {
        return response;
      }

      if (response.status !== 429 && response.status < 500) {
        // Client errors are permanent: do not retry.
        throw new PermanentError(`metrics_http_${response.status}`);
      }
    } catch (error) {
      if (attempt === 2 || error instanceof PermanentError) {
        throw error;
      }
    } finally {
      clearTimeout(timer);
    }

    await sleep(1500 * (attempt + 1));
  }

  throw new Error("metrics_unavailable");
}

function chunks<T>(items: T[], size: number): T[][] {
  const out: T[][] = [];

  for (let i = 0; i < items.length; i += size) {
    out.push(items.slice(i, i + size));
  }

  return out;
}

function numberOrNull(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

export const fetchIcite: IciteFetcher = async (pmids) => {
  const result = new Map<string, IciteRecord>();
  const unique = [...new Set(pmids.filter((id) => /^\d+$/.test(id)))];

  for (const batch of chunks(unique, 200)) {
    const params = new URLSearchParams({
      pmids: batch.join(","),
      fl: "pmid,year,journal,relative_citation_ratio,citation_count",
    });
    const response = await fetchWithRetry(`https://icite.od.nih.gov/api/pubs?${params.toString()}`);
    const payload = (await response.json()) as { data?: Record<string, unknown>[] };

    for (const entry of payload.data ?? []) {
      const pmid = String(entry.pmid ?? "");

      if (pmid) {
        result.set(pmid, {
          pmid,
          rcr: numberOrNull(entry.relative_citation_ratio),
          citations: numberOrNull(entry.citation_count),
          journal: String(entry.journal ?? ""),
          year: numberOrNull(entry.year),
        });
      }
    }
  }

  return result;
};

export const fetchSemanticScholar: S2Fetcher = async (pmids) => {
  const result = new Map<string, S2Record>();
  const unique = [...new Set(pmids.filter((id) => /^\d+$/.test(id)))];

  for (const [index, batch] of chunks(unique, 400).entries()) {
    if (index > 0) {
      await sleep(1100);
    }

    const response = await fetchWithRetry(
      "https://api.semanticscholar.org/graph/v1/paper/batch?fields=influentialCitationCount,citationCount,externalIds",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ids: batch.map((id) => `PMID:${id}`) }),
      },
    );
    const payload = (await response.json()) as (Record<string, unknown> | null)[];

    payload.forEach((entry, position) => {
      if (!entry) {
        return;
      }

      const ids = (entry.externalIds ?? {}) as Record<string, unknown>;
      const pmid = String(ids.PubMed ?? batch[position] ?? "");

      result.set(pmid, {
        pmid,
        influential: numberOrNull(entry.influentialCitationCount),
        citations: numberOrNull(entry.citationCount),
      });
    });
  }

  return result;
};
