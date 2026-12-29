import "server-only";
import { z } from "zod/v4";
import { getInputs, listRows } from "@/lib/db/repository";
import { publicationIndex, type PublicationRef } from "@/lib/pipeline/views";
import { titleTokens } from "@/lib/pipeline/text";
import { saveRow } from "@/lib/records/save-row";
import { captureAsExhibit, quoteOnPage, webResearch } from "./agent";
import { requestPage } from "./page-requests";
import type { JobContext } from "./jobs";

/**
 * News coverage of each publication, found by Elpis (the user only reviews
 * the result). Sources: Altmetric's news list when ALTMETRIC_API_KEY is set,
 * otherwise Claude searches the news for each paper. Every article is filed
 * as the exhibit "[Journal] ([Year]) - News Outlet - [Outlet]" only if its
 * printed text clearly refers to the paper (its title, or its journal plus an
 * author's surname); quotes are kept only if found word for word in it. The
 * outlet's own About page supplies its readership ("About [Outlet]").
 */

const Coverage = z.object({
  articles: z
    .array(
      z.object({
        outlet: z.string().describe("The news outlet's name as it calls itself."),
        url: z.string().describe("URL of the news article (not a press-release aggregator copy unless that is the only source)."),
        headline: z.string().describe("The article's headline, exactly."),
        acclaim_quote: z.string().describe("One verbatim sentence from the article praising or describing the significance of the work, or empty."),
        acclaim_emphasis: z.array(z.string()),
        novelty_quote: z.string().describe("One verbatim sentence from the article calling the work new / novel / first / original, or empty."),
        novelty_emphasis: z.array(z.string()),
        about_url: z.string().describe("URL of the outlet's own About page stating its readership or reach, or empty."),
        readership_quote: z.string().describe("One verbatim sentence from that About page stating readership / audience / reach, or empty."),
        notability: z.number().describe("1 (most notable outlet) to 5 (least)."),
      }),
    )
    .describe("Every genuine news article (not the journal's own page, not PubMed, not a citation) that reports on this specific paper."),
});

const SYSTEM = `You find news coverage of one scientific paper for an immigration petition. Accuracy matters more than speed: search thoroughly (title, DOI, journal, author names, key findings) and read each article (web_fetch) before including it.
- Include only real news or science-news articles that report on THIS paper (e.g. news sites, science news, university news releases republished by outlets). Exclude the journal itself, PubMed, Google Scholar, citation databases, social media posts and other papers.
- Quotes must be single sentences copied word for word from the page. Leave a quote empty rather than paraphrase.
- If there is no coverage, return an empty list.`;

interface AltmetricPost {
  title?: string;
  url?: string;
  author?: { name?: string };
}

async function altmetricNews(pmid: string): Promise<{ outlet: string; url: string; headline: string }[] | null> {
  const key = process.env.ALTMETRIC_API_KEY?.trim();

  if (!key || !pmid) return null;

  try {
    const response = await fetch(`https://api.altmetric.com/v1/fetch/pmid/${encodeURIComponent(pmid)}?key=${encodeURIComponent(key)}`, {
      cache: "no-store",
      signal: AbortSignal.timeout(20_000),
    });

    if (response.status === 404) return [];
    if (!response.ok) return null;

    const data = (await response.json()) as { posts?: { msm?: AltmetricPost[] } };

    return (data.posts?.msm ?? [])
      .filter((post) => post.url)
      .map((post) => ({ outlet: post.author?.name ?? "", url: post.url!, headline: post.title ?? "" }));
  } catch {
    return null;
  }
}

/** Does the printed article refer to this paper? Returns a reason to reject, or null. */
export function refersToPaper(text: string, pub: Pick<PublicationRef, "title" | "journal">, surnames: string[]): string | null {
  const lower = text.toLowerCase();
  const words = titleTokens(pub.title);
  const titleHits = words.filter((word) => lower.includes(word)).length;
  const titleShown = words.length > 0 && titleHits / words.length >= 0.7;
  const journalShown = pub.journal.trim() !== "" && lower.includes(pub.journal.trim().toLowerCase());
  const authorShown = surnames.some((surname) => surname.length > 2 && lower.includes(surname.toLowerCase()));

  return titleShown || (journalShown && authorShown) ? null : "The article does not clearly refer to this paper.";
}

export async function runNewsJob(ctx: JobContext): Promise<void> {
  const [rows, inputs] = await Promise.all([listRows(ctx.db, ctx.petitionId), getInputs(ctx.db, ctx.petitionId)]);
  const publications = rows.filter((row) => row.tableKey === "publications");
  const index = [...publicationIndex(publications).values()];
  const coverage = rows.filter((row) => row.tableKey === "media_coverage");
  const summaries = rows.filter((row) => row.tableKey === "media_summaries");
  const ownSurname = (inputs.records?.full_name ?? "").replace(/,.*$/, "").trim().split(/\s+/).pop() ?? "";

  ctx.setTotal(index.length);

  for (const pub of index) {
    if (ctx.isFinished(pub.rowId)) continue;
    if (ctx.outOfTime()) return;

    const authorSurnames = [
      ownSurname,
      ...rows
        .filter((row) => row.tableKey === "publication_authors" && row.values.pub_row_id === pub.rowId)
        .map((row) => (row.values.author ?? "").trim().split(/\s+/).pop() ?? ""),
    ].filter(Boolean);
    const label = `${pub.journal} (${pub.year})`;

    await ctx.progress(`Looking for news coverage of your paper in ${label}…`);

    const fromAltmetric = await altmetricNews(pub.pmid);
    const { data, pages } = await webResearch({
      system: SYSTEM,
      prompt:
        `Paper: "${pub.title}". Journal: ${pub.journal}, ${pub.year}.${pub.pmid ? ` PMID ${pub.pmid}.` : ""}` +
        (authorSurnames.length > 0 ? ` Authors include: ${[...new Set(authorSurnames)].slice(0, 8).join(", ")}.` : "") +
        (fromAltmetric && fromAltmetric.length > 0
          ? `\nAltmetric lists these news articles about it; read each and report the genuine ones:\n${fromAltmetric.map((post) => `- ${post.outlet}: ${post.url}`).join("\n")}`
          : "\nFind every news article about this paper."),
      schema: Coverage,
      maxSearches: 15,
      maxFetches: 20,
    });

    const filed: { outlet: string; itemId: string; notability: number }[] = [];
    const unfiled: { outlet: string; url: string; reason: string }[] = [];
    const already = new Set(coverage.filter((row) => row.values.pub_row_id === pub.rowId).map((row) => (row.values.outlet ?? "").toLowerCase()));

    for (const article of data.articles) {
      if (ctx.outOfTime()) break;
      if (!article.url || !article.outlet || already.has(article.outlet.toLowerCase())) continue;

      const page = await captureAsExhibit(ctx.db, ctx.petitionId, {
        url: article.url,
        title: `${label} - News Outlet - ${article.outlet}`,
        tags: ["major_significance", "news:article"],
        mustContain: [],
        fallbackText: pages.get(article.url),
        accept: (text) => refersToPaper(text, pub, authorSurnames),
      });

      if (page.status !== "ok") {
        unfiled.push({ outlet: article.outlet.trim(), url: article.url, reason: page.reason });
        await requestPage(ctx.db, ctx.petitionId, {
          kind: "news_article",
          criterion: "major_significance",
          title: `${article.outlet.trim()}: “${article.headline.trim()}”`,
          url: article.url,
          why: page.reason,
          subjectType: "outlet",
          subject: article.outlet.trim(),
          subjectKey: `${pub.rowId}|${article.outlet.trim().toLowerCase()}`,
          needs: ["acclaim"],
          quotes: [
            { kind: "acclaim", quote: article.acclaim_quote, emphasis: article.acclaim_emphasis },
            { kind: "novelty", quote: article.novelty_quote, emphasis: article.novelty_emphasis },
          ].filter((quote) => quote.quote.trim()),
          extra: { pub_row_id: pub.rowId, headline: article.headline.trim(), paper_terms: [pub.journal, ...authorSurnames].filter((term) => term.length > 2).join("|") },
        });
        continue;
      }

      // The outlet's readership, from its own About page.
      let readershipQuote = "";
      let readershipEvidence = "";

      if (article.about_url && article.readership_quote.trim()) {
        const about = await captureAsExhibit(ctx.db, ctx.petitionId, {
          url: article.about_url,
          title: `About ${article.outlet}`,
          tags: ["records", "outlets:about"],
          mustContain: [],
          fallbackText: pages.get(article.about_url),
          accept: (text) => (quoteOnPage(article.readership_quote, text) ? null : "The readership sentence is not on the page."),
        });

        if (about.status === "ok") {
          readershipQuote = article.readership_quote.trim();
          readershipEvidence = about.item.id;
        }
      }

      const keep = (quote: string) => (quote.trim() && quoteOnPage(quote, page.text) ? quote.trim() : "");
      const emphasis = (quote: string, words: string[]) => words.filter((word) => quote.toLowerCase().includes(word.toLowerCase())).join(" | ");
      const acclaim = keep(article.acclaim_quote);
      const novelty = keep(article.novelty_quote);

      await saveRow(ctx.db, ctx.petitionId, ctx.userId, {
        criterionKey: "records",
        tableKey: "media_coverage",
        values: {
          pub_row_id: pub.rowId,
          outlet: article.outlet.trim(),
          headline: article.headline.trim(),
          acclaim_quote: acclaim,
          acclaim_emphasis: emphasis(acclaim, article.acclaim_emphasis),
          novelty_quote: novelty,
          novelty_emphasis: emphasis(novelty, article.novelty_emphasis),
          excerpt: acclaim,
          excerpt_emphasis: emphasis(acclaim, article.acclaim_emphasis),
          readership_quote: readershipQuote,
          readership_evidence: readershipEvidence,
          featured: "",
          source: fromAltmetric ? "altmetric" : "elpis",
          article_url: article.url,
        },
        evidenceItemIds: [page.item.id],
      });

      filed.push({ outlet: article.outlet, itemId: page.item.id, notability: article.notability });
    }

    // The most notable outlets become worked examples in the letter.
    const fresh = (await listRows(ctx.db, ctx.petitionId)).filter((row) => row.tableKey === "media_coverage" && row.values.pub_row_id === pub.rowId);
    const top = new Set(
      [...filed]
        .sort((a, b) => a.notability - b.notability)
        .slice(0, 3)
        .map((entry) => entry.outlet.toLowerCase()),
    );

    for (const row of fresh) {
      if (top.has((row.values.outlet ?? "").toLowerCase()) && row.values.featured !== "yes" && row.values.acclaim_quote) {
        await saveRow(ctx.db, ctx.petitionId, ctx.userId, {
          rowId: row.id,
          criterionKey: row.criterionKey,
          tableKey: row.tableKey,
          values: { ...row.values, featured: "yes" },
          evidenceItemIds: row.evidenceItemIds,
        });
      }
    }

    // "N news outlets discussed this paper", citing the article printouts.
    if (fresh.length > 0) {
      const summary = summaries.find((row) => row.values.pub_row_id === pub.rowId);

      await saveRow(ctx.db, ctx.petitionId, ctx.userId, {
        rowId: summary?.id,
        criterionKey: "records",
        tableKey: "media_summaries",
        values: { ...(summary?.values ?? {}), pub_row_id: pub.rowId, outlet_count: String(new Set(fresh.map((row) => (row.values.outlet ?? "").toLowerCase())).size), source: "elpis" },
        evidenceItemIds: [...new Set(fresh.flatMap((row) => row.evidenceItemIds.slice(0, 1)))],
      });
    }

    await ctx.finish(
      pub.rowId,
      [
        filed.length > 0 ? `${label}: found ${filed.length} news article${filed.length === 1 ? "" : "s"} (${filed.map((entry) => entry.outlet).join(", ")}).` : "",
        unfiled.length > 0
          ? `${label}: found ${unfiled.length} news article${unfiled.length === 1 ? "" : "s"} that could not be filed automatically (${unfiled.map((entry) => `${entry.outlet}: ${entry.reason}`).join("; ")}). Save ${unfiled.length === 1 ? "it" : "them"} as PDF from “Pages for you to save”.`
          : "",
        filed.length === 0 && unfiled.length === 0 ? `${label}: no news coverage found.` : "",
      ]
        .filter(Boolean)
        .join(" "),
      unfiled.length > 0,
    );
  }
}
