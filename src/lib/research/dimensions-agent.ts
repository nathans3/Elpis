import "server-only";
import { listRows } from "@/lib/db/repository";
import { publicationIndex } from "@/lib/pipeline/views";
import { saveRow } from "@/lib/records/save-row";
import { captureAsExhibit, quoteOnPage } from "./agent";
import type { JobContext } from "./jobs";

/**
 * IV.B11 Field Citation Ratio, from each paper's public Dimensions details
 * page (badge.dimensions.ai; no login, and not the metrics API, whose terms
 * require a registered organization). For every publication with a PMID or
 * DOI: the FCR, and Dimensions' own sentence on how cited the paper is,
 * copied word for word ("Compared to other publications in the same field,
 * this publication is extremely highly cited and has received approximately
 * 4.20 times more citations than average."). The page is filed as the
 * exhibit and the sentence checked against it. Results only.
 */

export interface DimensionsDetails {
  fcr: number | null;
  rcr: number | null;
  citations: number | null;
  /** "extremely highly cited" | "highly cited" | "" (other wordings are not acclaim). */
  acclaim: string;
  /** The page's own sentence, verbatim, or "". */
  sentence: string;
}

const number = (value: string | undefined) => {
  const parsed = Number((value ?? "").replace(/,/g, ""));

  return value && Number.isFinite(parsed) ? parsed : null;
};

/** Read the details page's text (pure, tested). */
export function parseDimensionsDetails(pageText: string): DimensionsDetails {
  const text = pageText.replace(/\s+/g, " ");
  const sentence = text.match(/Compared to other publications in the same field, this publication is [^.]*?(?:\d+(?:\.\d+)?[^.]*?)?\./)?.[0]?.trim() ?? "";
  const acclaim = /extremely highly cited/i.test(sentence) ? "extremely highly cited" : /\bhighly cited/i.test(sentence) ? "highly cited" : "";

  return {
    fcr: number(text.match(/([\d.,]+)\s*Field Citation Ratio/i)?.[1]),
    rcr: number(text.match(/([\d.,]+)\s*Relative Citation Ratio/i)?.[1]),
    citations: number(text.match(/has been cited ([\d,]+) times/i)?.[1]),
    acclaim,
    sentence: acclaim ? sentence : "",
  };
}

function htmlText(html: string): string {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&#39;|&rsquo;/g, "’")
    .replace(/&quot;/g, '"')
    .replace(/&nbsp;/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function dimensionsDetailsUrl(pub: { pmid?: string; doi?: string }): string | null {
  if (pub.pmid) return `https://badge.dimensions.ai/details/pmid/${pub.pmid}`;
  if (pub.doi) return `https://badge.dimensions.ai/details/doi/${encodeURIComponent(pub.doi)}`;

  return null;
}

export async function runDimensionsJob(ctx: JobContext): Promise<void> {
  const rows = await listRows(ctx.db, ctx.petitionId);
  const pubs = [...publicationIndex(rows.filter((row) => row.tableKey === "publications")).values()];
  const metrics = rows.filter((row) => row.tableKey === "publication_metrics");

  ctx.setTotal(pubs.length);

  for (const pub of pubs) {
    if (ctx.isFinished(pub.rowId)) continue;
    if (ctx.outOfTime()) return;

    const pubRow = rows.find((row) => row.id === pub.rowId);
    const url = dimensionsDetailsUrl({ pmid: pub.pmid, doi: pubRow?.values.doi?.trim() });
    const label = `${pub.journal} (${pub.year})`;

    if (!url) {
      await ctx.finish(pub.rowId, `${label}: no PMID or DOI, so Dimensions could not be checked.`);
      continue;
    }

    const existing = metrics.find((row) => row.values.pub_row_id === pub.rowId);

    // Already read from this paper's page: keep it until the run starts fresh.
    if (existing?.values.fcr_source === url && existing.values.fcr_evidence) {
      await ctx.finish(pub.rowId);
      continue;
    }

    await ctx.progress(`Reading the Dimensions record of your paper in ${label}…`);
    let text = "";

    try {
      const response = await fetch(url, { headers: { Accept: "text/html" }, signal: AbortSignal.timeout(30_000) });
      text = response.ok ? htmlText(await response.text()) : "";
    } catch {
      text = "";
    }

    const details = parseDimensionsDetails(text);

    if (details.fcr === null) {
      await ctx.finish(pub.rowId, `${label}: Dimensions has no Field Citation Ratio for this paper yet.`);
      continue;
    }

    const page = await captureAsExhibit(ctx.db, ctx.petitionId, {
      url,
      title: `Dimensions - ${label}`,
      tags: ["major_significance", "major_significance:fcr"],
      mustContain: ["Field Citation Ratio"],
      fallbackText: text,
      quote: details.sentence,
      accept: (printed) => (details.sentence && !quoteOnPage(details.sentence, printed) ? "The acclaim sentence is not on the printed page." : null),
    });

    if (page.status !== "ok") {
      await ctx.finish(pub.rowId, `${label}: the Dimensions page could not be filed (${page.reason}).`);
      continue;
    }

    await saveRow(ctx.db, ctx.petitionId, ctx.userId, {
      rowId: existing?.id,
      criterionKey: "authorship",
      tableKey: "publication_metrics",
      values: {
        ...(existing?.values ?? {}),
        pub_row_id: pub.rowId,
        fcr: String(details.fcr),
        fcr_acclaim: details.acclaim,
        fcr_evidence: page.item.id,
        fcr_quote: details.sentence,
        fcr_source: url,
      },
      evidenceItemIds: existing?.evidenceItemIds ?? [],
    });
    await ctx.finish(
      pub.rowId,
      `${label}: FCR ${details.fcr}${details.acclaim ? `, “${details.acclaim}”` : ""} (Dimensions page filed).`,
    );
  }
}
