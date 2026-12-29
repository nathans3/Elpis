import "server-only";
import { z } from "zod/v4";
import { listRows } from "@/lib/db/repository";
import { normalizeJournalName } from "@/lib/research/journals";
import { uniqueJournals } from "@/lib/pipeline/views";
import { saveRow } from "@/lib/records/save-row";
import { captureAsExhibit, quoteOnPage, researchEnabled, webResearch } from "./agent";
import { findAboutPageOpen } from "./journal-pages-open";
import { requestPage } from "./page-requests";
import { reuseVerifiedQuotes } from "./shared-pages";
import type { JobContext } from "./jobs";

/**
 * For every journal the petitioner published in or sits on the board of:
 * find the journal's own About / Aims and scope / editorial policy page, file
 * it as the exhibit "About [Journal]", and take verbatim sentences from it:
 *   - "about": what the journal is (editorial boards, journal descriptions)
 *   - "originality": it publishes only original / novel work (IV.A2)
 *   - "significance": it publishes only significant work (IV.B4)
 * Each sentence is saved as a quotation only if it is found in the filed page.
 */

const AboutPage = z.object({
  found: z.boolean().describe("True only if the journal's own official About / Aims and Scope / editorial policy page was found."),
  page_url: z.string().describe("URL of that page (the journal's or publisher's official site), or empty."),
  journal_name_on_page: z.string().describe("The journal's name exactly as printed on that page."),
  about_quote: z.string().describe("One verbatim sentence from the page describing what the journal is, or empty."),
  originality_quote: z
    .string()
    .describe("One verbatim sentence from the page showing it publishes only original / novel / previously unpublished research, or empty if the page does not say so."),
  originality_emphasis: z.array(z.string()).describe("Words inside originality_quote to emphasise, e.g. 'original', 'novel'."),
  significance_quote: z
    .string()
    .describe("One verbatim sentence from the page showing it publishes only significant / high-impact / important research, or empty."),
  significance_emphasis: z.array(z.string()).describe("Words inside significance_quote to emphasise."),
  note: z.string().describe("One short sentence on what was found or why not."),
});

const SYSTEM = `You research scientific journals for an immigration petition. Accuracy matters more than speed: take the time to find the right page.
- Find the journal's OWN official page (journal or publisher website) that describes it: "About the journal", "Aims and scope", "Editorial policies". Never use Wikipedia, aggregators, predatory-journal lists or search-result snippets.
- Read the page itself (web_fetch) before answering.
- Every quote must be ONE sentence copied word for word from that page. If the page does not say something, leave that quote empty. Never paraphrase or combine sentences.`;

type Kind = "about" | "originality" | "significance";

export async function runJournalsJob(ctx: JobContext): Promise<void> {
  const rows = await listRows(ctx.db, ctx.petitionId);
  const publications = rows.filter((row) => row.tableKey === "publications");
  const boards = rows.filter((row) => row.tableKey === "editorial_boards" && (row.values.journal ?? "").trim());
  const journals = new Map<string, { name: string; needs: Kind[] }>();

  for (const journal of uniqueJournals(publications)) {
    journals.set(journal.key, { name: journal.name, needs: ["about", "originality", "significance"] });
  }

  for (const board of boards) {
    const name = board.values.journal!.trim();
    const key = normalizeJournalName(name);
    const entry = journals.get(key) ?? { name, needs: [] };

    if (!entry.needs.includes("about")) entry.needs.push("about");

    journals.set(key, entry);
  }

  const quotes = rows.filter((row) => row.tableKey === "quotes" && row.values.subject_type === "journal" && row.values.verification === "verified");
  const issnsOf = (key: string) =>
    publications
      .filter((row) => normalizeJournalName(row.values.journal ?? "") === key)
      .flatMap((row) => (row.values.issn ?? "").split(","))
      .map((issn) => issn.trim())
      .filter(Boolean);
  const have = (key: string, kind: Kind) => quotes.some((row) => row.values.subject_key === key && row.values.kind === kind);

  ctx.setTotal(journals.size);

  for (const [key, journal] of journals) {
    if (ctx.isFinished(key)) continue;
    if (ctx.outOfTime()) return;

    let missing = journal.needs.filter((kind) => !have(key, kind));

    if (missing.length === 0) {
      await ctx.finish(key);
      continue;
    }

    // Already verified in another of your petitions: reuse it.
    const reused = await reuseVerifiedQuotes(ctx.db, ctx.petitionId, ctx.userId, { type: "journal", key, name: journal.name }, missing);
    missing = missing.filter((kind) => !reused.includes(kind));

    if (missing.length === 0) {
      await ctx.finish(key, `${journal.name}: reused its About page and ${reused.join(", ")} wording from your other petition.`);
      continue;
    }

    await ctx.progress(`Reading the About page of ${journal.name}…`);

    const { data, pages } = researchEnabled()
      ? await webResearch({
          system: SYSTEM,
          prompt: `Journal: "${journal.name}".\nFind its official About / Aims and scope / editorial policy page and return the sentences asked for. Needed: ${missing.join(", ")}.`,
          schema: AboutPage,
        })
      : await openAboutPage(journal.name, issnsOf(key), missing);

    if (!data.found || !data.page_url) {
      await requestPage(ctx.db, ctx.petitionId, {
        kind: "quote_page",
        criterion: missing.includes("significance") && !missing.includes("originality") ? "major_significance" : "original_contributions",
        title: `About page of ${journal.name}`,
        url: `https://www.google.com/search?q=${encodeURIComponent(`${journal.name} journal aims and scope`)}`,
        why: `Elpis could not find or open it (${data.note}).`,
        subjectType: "journal",
        subject: journal.name,
        subjectKey: key,
        needs: missing,
        quotes: [],
      });
      await ctx.finish(key, `${journal.name}: no official About page found (${data.note}). Save it yourself from “Pages for you to save”.`);
      continue;
    }

    const name = data.journal_name_on_page.trim() || journal.name;
    const page = await captureAsExhibit(ctx.db, ctx.petitionId, {
      url: data.page_url,
      title: `About ${journal.name}`,
      tags: ["records", "journals:about"],
      // Found by plain rules (no Claude): the quotes are checked on the page below.
      mustContain: researchEnabled() ? [name] : [],
      fallbackText: pages.get(data.page_url),
    });

    if (page.status !== "ok") {
      await requestPage(ctx.db, ctx.petitionId, {
        kind: "quote_page",
        criterion: "original_contributions",
        title: `About page of ${journal.name}`,
        url: data.page_url,
        why: page.reason,
        subjectType: "journal",
        subject: journal.name,
        subjectKey: key,
        needs: missing,
        quotes: [
          { kind: "about", quote: data.about_quote, emphasis: [] },
          { kind: "originality", quote: data.originality_quote, emphasis: data.originality_emphasis },
          { kind: "significance", quote: data.significance_quote, emphasis: data.significance_emphasis },
        ].filter((quote) => missing.includes(quote.kind as Kind) && quote.quote.trim()),
      });
      await ctx.finish(key, `${journal.name}: the About page could not be filed (${page.reason}). Save it from “Pages for you to save”.`);
      continue;
    }

    const found: string[] = [];
    const candidates: [Kind, string, string[]][] = [
      ["about", data.about_quote, []],
      ["originality", data.originality_quote, data.originality_emphasis],
      ["significance", data.significance_quote, data.significance_emphasis],
    ];

    for (const [kind, quote, emphasis] of candidates) {
      if (!missing.includes(kind) || !quote.trim() || !quoteOnPage(quote, page.text)) continue;

      const saved = await saveRow(ctx.db, ctx.petitionId, ctx.userId, {
        criterionKey: "records",
        tableKey: "quotes",
        values: {
          subject_type: "journal",
          subject: journal.name,
          kind,
          quote: quote.trim(),
          emphasis: emphasis.filter((word) => quote.toLowerCase().includes(word.toLowerCase())).join(" | "),
          source_evidence: page.item.id,
          source: "elpis",
        },
        evidenceItemIds: [],
      });

      if (saved.values.verification === "verified") found.push(kind);
    }

    await ctx.finish(
      key,
      found.length > 0
        ? `${journal.name}: filed "About ${journal.name}" and found ${found.join(", ")} wording.`
        : `${journal.name}: filed its About page, but it does not state ${missing.join(" or ")} in so many words.`,
    );
  }
}

/** Without Claude: the journal's homepage (OpenAlex) and its about pages, sentences picked by rules. */
async function openAboutPage(
  name: string,
  issns: string[],
  needs: Kind[],
): Promise<{ data: z.infer<typeof AboutPage>; pages: Map<string, string> }> {
  const found = await findAboutPageOpen(name, issns, needs).catch(() => null);
  const emphasis = (quote: string | undefined, words: RegExp) => [...new Set((quote ?? "").match(words) ?? [])];

  return {
    data: {
      found: Boolean(found),
      page_url: found?.url ?? "",
      journal_name_on_page: "",
      about_quote: found?.sentences.about ?? "",
      originality_quote: found?.sentences.originality ?? "",
      originality_emphasis: emphasis(found?.sentences.originality, /\b(original|novel|unpublished)\b/gi),
      significance_quote: found?.sentences.significance ?? "",
      significance_emphasis: emphasis(found?.sentences.significance, /\b(significant|significance|high[- ]impact|important|outstanding|exceptional)\b/gi),
      note: found ? "Found from the journal's homepage." : "the journal's own site could not be read automatically",
    },
    pages: new Map(),
  };
}
