import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { EvidenceRow } from "@/lib/types";
import { listRows, upsertRow } from "@/lib/db/repository";
import { serverEnv } from "@/lib/env";
import { convertIds } from "./idconv";
import { takeSlot } from "./pubmed";
import { storeGeneratedPdf } from "./store";

/**
 * Attach each paper's published PDF straight from its PMID, when the paper is
 * open access: PubMed Central's open-access dataset first, then Europe PMC.
 * Papers that are not open access are marked so the user knows to upload the
 * PDF themselves. Files go through the same checks as a user upload.
 *
 * Row value `fulltext`: "pmc" (attached), "not_open_access", "failed".
 */

export type FullTextStatus = "pmc" | "not_open_access" | "failed";

/** PMC's open-access articles, published by NCBI as an open dataset on AWS. */
const PMC_OPEN_DATA = "https://pmc-oa-opendata.s3.amazonaws.com";
const EUROPE_PMC = "https://www.ebi.ac.uk/europepmc/webservices/rest/search";

function lookupOff(): boolean {
  return process.env.FULLTEXT_LOOKUP === "off";
}

async function fetchWithTimeout(url: string, ms = 20_000): Promise<Response | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ms);

  try {
    return await fetch(url, {
      signal: controller.signal,
      cache: "no-store",
      headers: { "User-Agent": "Elpis/1.0 (petition builder; open-access full text)" },
      redirect: "follow",
    });
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function downloadPdf(url: string): Promise<Uint8Array | null> {
  const response = await fetchWithTimeout(url, 40_000);

  if (!response?.ok) {
    return null;
  }

  const declared = Number(response.headers.get("content-length") ?? "0");

  if (declared > serverEnv.maxEvidenceBytes) {
    return null;
  }

  const bytes = new Uint8Array(await response.arrayBuffer());
  const header = new TextDecoder().decode(bytes.subarray(0, 5));

  return header === "%PDF-" && bytes.byteLength <= serverEnv.maxEvidenceBytes ? bytes : null;
}

/**
 * The PDF of an open-access PMC article: list the article's metadata files
 * (one per version), read the newest, and turn its s3:// PDF link into HTTPS.
 */
async function pmcOpenDataPdfUrl(pmcid: string): Promise<string | null | "unreachable"> {
  const listing = await fetchWithTimeout(`${PMC_OPEN_DATA}/?list-type=2&prefix=${encodeURIComponent(`metadata/${pmcid}.`)}&max-keys=20`);

  if (!listing?.ok) {
    return "unreachable";
  }

  const keys = [...(await listing.text()).matchAll(/<Key>(metadata\/PMC\d+\.(\d+)\.json)<\/Key>/g)]
    .map((match) => ({ key: match[1]!, version: Number(match[2]) }))
    .sort((a, b) => b.version - a.version);

  if (keys.length === 0) {
    return null;
  }

  const meta = await fetchWithTimeout(`${PMC_OPEN_DATA}/${keys[0]!.key}`);

  if (!meta?.ok) {
    return "unreachable";
  }

  const data = (await meta.json().catch(() => null)) as { pdf_url?: string; is_retracted?: boolean } | null;
  const pdf = data?.pdf_url?.match(/^s3:\/\/pmc-oa-opendata\/([^?]+)/);

  return pdf && !data?.is_retracted ? `${PMC_OPEN_DATA}/${pdf[1]}` : null;
}

/** Europe PMC: open-access full-text PDF links for a PubMed record. */
async function europePmcPdfUrls(pmid: string): Promise<string[]> {
  const params = new URLSearchParams({ query: `EXT_ID:${pmid} AND SRC:MED`, resultType: "core", format: "json" });
  const response = await fetchWithTimeout(`${EUROPE_PMC}?${params.toString()}`);

  if (!response?.ok) {
    return [];
  }

  const data = (await response.json().catch(() => null)) as {
    resultList?: { result?: { isOpenAccess?: string; fullTextUrlList?: { fullTextUrl?: { documentStyle?: string; availabilityCode?: string; url?: string }[] } }[] };
  } | null;
  const result = data?.resultList?.result?.[0];

  return (result?.fullTextUrlList?.fullTextUrl ?? [])
    .filter((entry) => entry.documentStyle === "pdf" && (entry.availabilityCode === "OA" || entry.availabilityCode === "F") && entry.url)
    .map((entry) => entry.url!)
    // Europe PMC's own PDF renderer refuses server requests; PMC's dataset covers those papers.
    .filter((url) => !/europepmc\.org\/articles\//.test(url));
}

export interface FullTextResult {
  status: FullTextStatus;
  bytes?: Uint8Array;
  url?: string;
}

/** Find and download the open-access PDF of one paper. */
export async function findOpenAccessPdf(pmid: string, knownPmcid = ""): Promise<FullTextResult> {
  if (lookupOff()) {
    return { status: "failed" };
  }

  try {
    const pmcid = knownPmcid || (await convertIds([pmid]))[0]?.pmcid || "";
    const urls: string[] = [];
    let unreachable = false;

    if (pmcid) {
      const oa = await pmcOpenDataPdfUrl(pmcid);

      if (oa === "unreachable") unreachable = true;
      else if (oa) urls.push(oa);
    }

    urls.push(...(await europePmcPdfUrls(pmid)));

    for (const url of [...new Set(urls)]) {
      const bytes = await downloadPdf(url);

      if (bytes) {
        return { status: "pmc", bytes, url };
      }
    }

    // No downloadable open-access PDF is "not open access"; when PMC could not
    // be reached the paper is tried again on the next run.
    return { status: unreachable ? "failed" : "not_open_access" };
  } catch {
    return { status: "failed" };
  }
}

/**
 * Attach open-access PDFs to publication rows that have a PMID and no PDF yet
 * (and were not tried before). Returns the rows as saved.
 */
export async function attachFullText(
  db: SupabaseClient,
  petitionId: string,
  options: { rowIds?: string[]; retry?: boolean } = {},
): Promise<EvidenceRow[]> {
  const rows = (await listRows(db, petitionId)).filter(
    (row) =>
      row.tableKey === "publications" &&
      (!options.rowIds || options.rowIds.includes(row.id)) &&
      /^\d+$/.test(row.values.pmid ?? "") &&
      row.evidenceItemIds.length === 0 &&
      // "failed" (a source was down) is tried again; "not_open_access" is not.
      (options.retry || !row.values.fulltext || row.values.fulltext === "failed"),
  );
  const saved: EvidenceRow[] = [];
  // Look the papers up a few at a time (each can take many seconds); saving
  // stays one at a time.
  let next = 0;
  const pending: Promise<void>[] = [];
  const settled = new Map<string, FullTextResult>();
  const worker = async () => {
    while (next < rows.length) {
      const row = rows[next++]!;
      settled.set(row.id, await findOpenAccessPdf(row.values.pmid!).catch((): FullTextResult => ({ status: "failed" })));
    }
  };

  for (let index = 0; index < Math.min(4, rows.length); index += 1) pending.push(worker());

  await Promise.all(pending);

  for (const row of rows) {
    const pmid = row.values.pmid!;
    const found = settled.get(row.id)!;
    let evidenceItemIds = row.evidenceItemIds;
    let status = found.status;

    if (found.status === "pmc" && found.bytes) {
      try {
        const item = await storeGeneratedPdf(db, {
          petitionId,
          bytes: found.bytes,
          title: (row.values.title ?? `PMID ${pmid}`).slice(0, 240),
          criterionKeys: ["authorship"],
          researchMeta: {
            sourceUrl: found.url ?? "",
            resolvedDomain: found.url ? new URL(found.url).hostname : "",
            officialDomainVerified: true,
            retrievedAt: new Date().toISOString(),
            quote: "",
            emphasisPhrase: null,
            query: `PMID ${pmid}`,
          },
        });
        evidenceItemIds = [item.id];
      } catch {
        status = "failed";
      }
    }

    saved.push(
      await upsertRow(db, {
        rowId: row.id,
        petitionId,
        criterionKey: row.criterionKey,
        tableKey: row.tableKey,
        rowIndex: row.rowIndex,
        values: { ...row.values, fulltext: status },
        evidenceItemIds,
      }),
    );
  }

  return saved;
}
