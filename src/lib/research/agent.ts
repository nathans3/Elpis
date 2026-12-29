import "server-only";
import { askBridge, bridgeEnabled } from "@/lib/ai/bridge";
import Anthropic from "@anthropic-ai/sdk";
import { z } from "zod/v4";
import type { SupabaseClient } from "@supabase/supabase-js";
import { PDFDocument, StandardFonts, rgb } from "pdf-lib";
import { claudeModel, claudeReadingEnabled } from "@/lib/ai/claude";
import { capturePagePdf } from "@/lib/pipeline/capture";
import { storeGeneratedPdf } from "@/lib/pipeline/store";
import { extractPdfText } from "@/lib/quotes/verify";
import { matchQuote } from "@/lib/quotes/match";
import type { EvidenceItem } from "@/lib/types";

/**
 * The research agents' shared tools. Claude searches and reads the web
 * (Anthropic's web_search / web_fetch server tools) and answers in a fixed
 * JSON shape; nothing it says is trusted on its own:
 *   - every page it names is printed to PDF and filed as an exhibit only if
 *     the printed text contains the names that page must show;
 *   - every quotation is checked against that printed text before use.
 * Accuracy over speed: high effort, many searches allowed, and a page that
 * cannot be confirmed is dropped rather than guessed.
 */

/** Research needs Claude (an Anthropic key) and can be turned off. */
export function researchEnabled(): boolean {
  return claudeReadingEnabled() && process.env.RESEARCH_AGENTS !== "off";
}

export class ResearchUnavailableError extends Error {
  constructor() {
    super("Elpis needs Claude to research this: add ANTHROPIC_API_KEY to the server.");
  }
}

const TIMEOUT_MS = 10 * 60 * 1000;

export interface WebResearchOptions<T> {
  system: string;
  prompt: string;
  schema: z.ZodType<T>;
  /** How many searches / page reads Claude may make (thoroughness). */
  maxSearches?: number;
  maxFetches?: number;
}

/**
 * One research question answered with web search and page reading, as JSON
 * matching `schema`. Continues paused server-tool turns until Claude is done.
 */
export interface WebResearchResult<T> {
  data: T;
  /** Text of every page Claude read with web_fetch, by URL (for printouts). */
  pages: Map<string, string>;
}

/** Page texts from web_fetch results, read defensively (shape varies by document type). */
function fetchedPages(content: Anthropic.Beta.BetaContentBlock[], into: Map<string, string>) {
  for (const block of content as unknown as Record<string, unknown>[]) {
    if (block.type !== "web_fetch_tool_result") continue;

    const result = block.content as Record<string, unknown> | undefined;
    const url = typeof result?.url === "string" ? result.url : "";
    const document = result?.content as Record<string, unknown> | undefined;
    const source = document?.source as Record<string, unknown> | undefined;
    const text = typeof source?.data === "string" && source.type !== "base64" ? source.data : "";

    if (url && text) into.set(url, text);
  }
}

export async function webResearch<T>(options: WebResearchOptions<T>): Promise<WebResearchResult<T>> {
  if (!researchEnabled()) {
    throw new ResearchUnavailableError();
  }

  if (bridgeEnabled()) {
    return askBridge(
      "research",
      {
        system: options.system,
        prompt: options.prompt,
        jsonSchema: z.toJSONSchema(options.schema, { target: "draft-7" }) as Record<string, unknown>,
        options: { maxSearches: options.maxSearches ?? 12, maxFetches: options.maxFetches ?? 12, pagesNote: "Return the text of every page you read in `pages` (url -> text): Elpis files it as the exhibit when no browser can print the page." },
      },
      options.schema,
    );
  }

  const client = new Anthropic({ timeout: TIMEOUT_MS, maxRetries: 3 });
  const format = { type: "json_schema" as const, schema: z.toJSONSchema(options.schema, { target: "draft-7" }) as Record<string, unknown> };
  const messages: Anthropic.Beta.BetaMessageParam[] = [{ role: "user", content: options.prompt }];
  const pages = new Map<string, string>();

  for (let turn = 0; turn < 10; turn += 1) {
    const stream = client.beta.messages.stream({
      model: claudeModel(),
      max_tokens: 32000,
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      system: options.system,
      output_config: { effort: "high", format },
      tools: [
        { type: "web_search_20260209", name: "web_search", max_uses: options.maxSearches ?? 12 },
        { type: "web_fetch_20260209", name: "web_fetch", max_uses: options.maxFetches ?? 12 },
      ],
      messages,
    });
    const message = await stream.finalMessage();
    fetchedPages(message.content, pages);

    if (message.stop_reason === "pause_turn") {
      messages.push({ role: "assistant", content: message.content });
      continue;
    }

    if (message.stop_reason === "refusal") {
      throw new Error("research_refused");
    }

    if (message.stop_reason === "max_tokens") {
      throw new Error("research_too_long");
    }

    const text = message.content
      .filter((block): block is Anthropic.Beta.BetaTextBlock => block.type === "text")
      .map((block) => block.text)
      .join("")
      .trim();

    return { data: options.schema.parse(JSON.parse(text)), pages };
  }

  throw new Error("research_incomplete");
}

/** Read one PDF already in the petition with Claude, answering as JSON. */
export async function readPdfWithClaude<T>(bytes: Uint8Array, system: string, prompt: string, schema: z.ZodType<T>): Promise<T> {
  if (!claudeReadingEnabled()) {
    throw new ResearchUnavailableError();
  }

  if (bridgeEnabled()) {
    return (await askBridge("read_pdf", { system, prompt, pdf: bytes, jsonSchema: z.toJSONSchema(schema, { target: "draft-7" }) as Record<string, unknown> }, schema)).data;
  }

  const client = new Anthropic({ timeout: TIMEOUT_MS, maxRetries: 3 });
  const format = { type: "json_schema" as const, schema: z.toJSONSchema(schema, { target: "draft-7" }) as Record<string, unknown> };
  const stream = client.beta.messages.stream({
    model: claudeModel(),
    max_tokens: 32000,
    betas: ["server-side-fallback-2026-07-01"],
    fallbacks: "default",
    system,
    output_config: { effort: "high", format },
    messages: [
      {
        role: "user",
        content: [
          { type: "document", source: { type: "base64", media_type: "application/pdf", data: Buffer.from(bytes).toString("base64") } },
          { type: "text", text: prompt },
        ],
      },
    ],
  });
  const message = await stream.finalMessage();

  if (message.stop_reason === "refusal" || message.stop_reason === "max_tokens") {
    throw new Error(`claude_${message.stop_reason}`);
  }

  const text = message.content
    .filter((block): block is Anthropic.Beta.BetaTextBlock => block.type === "text")
    .map((block) => block.text)
    .join("")
    .trim();

  return schema.parse(JSON.parse(text));
}

// ---------------------------------------------------------------------------
// Pages as exhibits
// ---------------------------------------------------------------------------

export type PageExhibit =
  | { status: "ok"; item: EvidenceItem; text: string }
  | { status: "rejected"; reason: string };

const SAFE = /[^\x20-\x7E -ÿ]/g;

/** A plain text printout of a page (used where no browser can print it). */
async function textPrintout(url: string, title: string, text: string, retrievedAt: string): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const size = 10;
  const width = 612 - 72 * 2;
  let page = pdf.addPage([612, 792]);
  let y = 792 - 72;

  const lineBreak = (value: string, use = font, fontSize = size) => {
    const words = value.replace(SAFE, " ").split(/\s+/);
    const lines: string[] = [];
    let line = "";

    for (const word of words) {
      const next = line ? `${line} ${word}` : word;

      if (use.widthOfTextAtSize(next, fontSize) > width && line) {
        lines.push(line);
        line = word;
      } else {
        line = next;
      }
    }

    if (line) lines.push(line);

    return lines;
  };

  const write = (value: string, use = font, fontSize = size, color = rgb(0, 0, 0)) => {
    for (const line of lineBreak(value, use, fontSize)) {
      if (y < 72) {
        page = pdf.addPage([612, 792]);
        y = 792 - 72;
      }

      page.drawText(line, { x: 72, y, size: fontSize, font: use, color });
      y -= fontSize * 1.45;
    }
  };

  write(title, bold, 12);
  write(`Source: ${url}`, font, 8, rgb(0.3, 0.3, 0.3));
  write(`Text of the page as retrieved on ${retrievedAt.slice(0, 10)}.`, font, 8, rgb(0.3, 0.3, 0.3));
  y -= 8;

  for (const paragraph of text.split(/\n{2,}/)) {
    write(paragraph);
    y -= 4;
  }

  return pdf.save();
}

/**
 * Print a web page to PDF and file it as an exhibit, but only when its text
 * shows every `mustContain` string (case-insensitive). With no browser on
 * the server (serverless hosting), the page text fetched by Claude is filed
 * as a dated text printout instead, under the same checks.
 */
export async function captureAsExhibit(
  db: SupabaseClient,
  petitionId: string,
  input: {
    url: string;
    title: string;
    tags: string[];
    mustContain: string[];
    /** Page text already fetched (for the no-browser fallback). */
    fallbackText?: string;
    quote?: string;
    /** Extra check on the printed text before filing: return a reason to reject, or null. */
    accept?: (text: string) => string | null;
  },
): Promise<PageExhibit> {
  const retrievedAt = new Date().toISOString();
  let bytes: Uint8Array | null = null;
  const captured = await capturePagePdf(input.url, { mustContain: input.mustContain });

  if (captured.status === "ok") {
    bytes = captured.bytes;
  } else if (captured.status === "mismatch") {
    return { status: "rejected", reason: `The page does not show: ${captured.missing.join(", ")}` };
  } else if (captured.status === "blocked") {
    return { status: "rejected", reason: "The site blocks automated access." };
  } else if (input.fallbackText) {
    const lower = input.fallbackText.toLowerCase();
    const missing = input.mustContain.filter((needle) => !lower.includes(needle.toLowerCase()));

    if (missing.length > 0) {
      return { status: "rejected", reason: `The page does not show: ${missing.join(", ")}` };
    }

    bytes = await textPrintout(input.url, input.title, input.fallbackText, retrievedAt);
  } else {
    return { status: "rejected", reason: `The page could not be printed (${captured.reason}).` };
  }

  const text = await extractPdfText(bytes).catch(() => "");
  const rejected = input.accept?.(text) ?? null;

  if (rejected) {
    return { status: "rejected", reason: rejected };
  }

  let host = "";

  try {
    host = new URL(input.url).hostname;
  } catch {
    host = "";
  }

  const item = await storeGeneratedPdf(db, {
    petitionId,
    bytes,
    title: input.title.slice(0, 240),
    criterionKeys: input.tags,
    researchMeta: {
      sourceUrl: input.url,
      resolvedDomain: host,
      officialDomainVerified: false,
      retrievedAt,
      quote: input.quote ?? "",
      emphasisPhrase: null,
      query: null,
    },
  });

  return { status: "ok", item, text };
}

/** Whether a quotation really appears in a page's printed text. */
export function quoteOnPage(quote: string, pageText: string): boolean {
  return Boolean(quote.trim()) && matchQuote(quote, pageText).ok;
}
