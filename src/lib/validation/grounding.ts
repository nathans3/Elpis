import type {
  DraftBlock,
  DraftWarning,
  EvidenceItem,
  TextRun,
} from "@/lib/types";
import { buildExhibitMap } from "@/lib/exhibits/engine";
import { APPROVED_TEMPLATE_QUOTES } from "./approved-quotes";

/**
 * Grounding guardrails. Generated drafts must only assert facts that trace back
 * to petitioner-approved evidence:
 *  - every in-text exhibit reference must resolve to an active evidence item;
 *  - every verbatim quote must correspond to approved, verified research whose
 *    stored quote contains the rendered text (no invented or altered quotes).
 *
 * These checks run server-side before a draft is saved and again before final
 * assembly, producing warnings that can block export when critical.
 */

export interface GroundingContext {
  evidence: EvidenceItem[];
  /**
   * Quote-registry rows (verbatim passages the user copied from evidence).
   * "verified" = found in the PDF text; "unreadable" = the PDF has no text
   * layer, so the user must check it by eye.
   */
  registeredQuotes?: { text: string; verification: string }[];
  /** User-entered titles/headlines printed in quotation marks. */
  recordTitles?: string[];
}

export function checkDraftGrounding(
  blocks: DraftBlock[],
  ctx: GroundingContext,
): DraftWarning[] {
  const warnings: DraftWarning[] = [];
  const map = buildExhibitMap(ctx.evidence);
  const activeIds = new Set(map.ordered.map((e) => e.evidenceItemId));

  const verifiedQuotes = ctx.evidence
    .filter(
      (item) =>
        item.researchMeta !== null &&
        item.verificationStatus === "verified" &&
        item.deletedAt === null,
    )
    .map((item) => normalizeQuote(item.researchMeta!.quote))
    .concat(APPROVED_TEMPLATE_QUOTES.map((entry) => normalizeQuote(entry.text)))
    .concat(
      (ctx.registeredQuotes ?? [])
        .filter((entry) => entry.verification === "verified")
        .map((entry) => normalizeQuote(entry.text)),
    )
    .concat((ctx.recordTitles ?? []).map((title) => normalizeQuote(title)));
  const manualCheckQuotes = (ctx.registeredQuotes ?? [])
    .filter((entry) => entry.verification === "unreadable")
    .map((entry) => normalizeQuote(entry.text));

  const walkRuns = (runs: TextRun[]) => {
    for (const run of runs) {
      if (run.exhibitRef) {
        for (const id of run.exhibitRef) {
          if (!activeIds.has(id)) {
            warnings.push({
              level: "critical",
              message: `A citation refers to evidence that is missing or deleted (${id}).`,
            });
          }
        }
      }
    }
  };

  for (const block of blocks) {
    if (block.kind === "paragraph" || block.kind === "pullquote") {
      walkRuns(block.runs);
    }

    if (block.kind === "table") {
      for (const row of block.table.rows) {
        for (const cell of row) {
          walkRuns(cell);
        }
      }
    }
  }

  for (const quote of extractQuotes(blocks)) {
    const normalized = normalizeQuote(quote);

    if (normalized.length < 12) {
      continue;
    }

    const supported = verifiedQuotes.some((approved) =>
      approved.includes(normalized),
    );

    if (!supported && manualCheckQuotes.some((entry) => entry.includes(normalized))) {
      warnings.push({
        level: "caution",
        message:
          "A quoted passage comes from a scanned PDF that Elpis cannot read. Check it word for word against the exhibit.",
      });
      continue;
    }

    if (!supported) {
      warnings.push({
        level: "critical",
        message:
          "A quoted passage is not backed by an approved, verified research source. Verify the source before filing.",
      });
    }
  }

  return warnings;
}

/** Extract text wrapped in straight or curly double quotes from all runs. */
export function extractQuotes(blocks: DraftBlock[]): string[] {
  const quotes: string[] = [];
  const pattern = /["\u201c]([^"\u201d]{6,})["\u201d]/g;

  const scan = (runs: TextRun[]) => {
    const text = runs
      .filter((run) => !run.exhibitRef)
      .map((run) => run.text)
      .join("");
    let match: RegExpExecArray | null;

    while ((match = pattern.exec(text)) !== null) {
      quotes.push(match[1]!);
    }
  };

  for (const block of blocks) {
    // Pull quotes repeat the petition's own sentences, not evidence.
    if (block.kind === "paragraph") {
      scan(block.runs);
    }

    if (block.kind === "bullets") {
      block.items.forEach(scan);
    }

    if (block.kind === "table") {
      for (const row of block.table.rows) {
        for (const cell of row) {
          scan(cell);
        }
      }
    }
  }

  return quotes;
}

export function normalizeQuote(value: string): string {
  return value
    .replace(/\[emphasis added\]/gi, " ")
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201c\u201d]/g, '"')
    .replace(/\s+/g, " ")
    // "funded [emphasis added], patented" -> "funded, patented"
    .replace(/\s+([,.;:)\]\u2026])/g, "$1")
    .trim()
    // A closing period inside the quotation marks is the sentence's, not the source's.
    .replace(/[.,;:]+$/, "")
    .toLowerCase();
}
