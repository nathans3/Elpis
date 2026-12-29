import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { listEvidence } from "@/lib/db/repository";
import { serverEnv } from "@/lib/env";
import { matchQuote } from "./match";

/**
 * Check a registered quote against the text of the evidence PDF it cites.
 *   verified   - every fragment is in the PDF, in order
 *   not_found  - a fragment is missing (the note says which)
 *   unreadable - the PDF has no text layer (scanned); the user checks by eye
 *   pending    - the evidence item has no stored file to read
 */

export type QuoteVerification = "verified" | "not_found" | "unreadable" | "pending";

export interface QuoteVerificationResult {
  status: QuoteVerification;
  note: string;
}

/** Extracted text by checksum, so a PDF is parsed once per server process. */
const textCache = new Map<string, string>();
const MAX_CACHE = 64;

export async function extractPdfText(bytes: Uint8Array): Promise<string> {
  const { getDocument } = await import(
    /* webpackIgnore: true */ "pdfjs-dist/legacy/build/pdf.mjs"
  );
  const doc = await getDocument({
    // A copy: pdf.js takes over (detaches) the buffer it is given, and the
    // caller often still needs the bytes (e.g. to store the exhibit).
    data: bytes.slice(),
    isEvalSupported: false,
    disableFontFace: true,
    useSystemFonts: false,
    verbosity: 0,
  }).promise;
  let text = "";

  try {
    for (let page = 1; page <= doc.numPages; page += 1) {
      const content = await (await doc.getPage(page)).getTextContent();

      // Browser-printed pages come as many small fragments (even single
      // glyphs): join them by position, adding a space only where the page
      // shows a gap and a line break where the line changes.
      let previous: { y: number; end: number; size: number } | null = null;

      for (const item of content.items) {
        if (!("str" in item)) continue;

        const transform = item.transform as number[];
        const x = transform[4] ?? 0;
        const y = transform[5] ?? 0;
        const size = Math.hypot(transform[2] ?? 0, transform[3] ?? 0) || item.height || 10;

        if (previous && item.str) {
          if (Math.abs(y - previous.y) > previous.size * 0.5) {
            if (!text.endsWith("\n")) text += "\n";
          } else if (x - previous.end > previous.size * 0.12 && !/\s$/.test(text) && !/^\s/.test(item.str)) {
            text += " ";
          }
        }

        text += item.str;
        previous = item.str ? { y, end: x + (item.width ?? 0), size } : previous;

        if (item.hasEOL) {
          text += "\n";
          previous = null;
        }
      }

      text += "\n";
    }
  } finally {
    await doc.destroy();
  }

  return text;
}

async function textForEvidence(
  db: SupabaseClient,
  storagePath: string,
  checksum: string | null,
): Promise<string | null> {
  const key = checksum ?? storagePath;
  const cached = textCache.get(key);

  if (cached !== undefined) {
    return cached;
  }

  const { data, error } = await db.storage.from(serverEnv.evidenceBucket).download(storagePath);

  if (error || !data) {
    return null;
  }

  const text = await extractPdfText(new Uint8Array(await data.arrayBuffer()));

  if (textCache.size >= MAX_CACHE) {
    textCache.delete(textCache.keys().next().value as string);
  }

  textCache.set(key, text);

  return text;
}

export async function verifyQuoteAgainstEvidence(
  db: SupabaseClient,
  petitionId: string,
  evidenceItemId: string,
  quote: string,
): Promise<QuoteVerificationResult> {
  const evidence = await listEvidence(db, petitionId);
  const item = evidence.find((entry) => entry.id === evidenceItemId && entry.deletedAt === null);

  if (!item) {
    return { status: "not_found", note: "The cited evidence item does not exist." };
  }

  if (!item.storagePath) {
    // Agent-researched sources carry their own verified quote.
    const stored = item.researchMeta?.quote ?? "";

    if (stored && matchQuote(quote, stored).ok) {
      return { status: "verified", note: "" };
    }

    return { status: "pending", note: "This evidence item has no PDF to check against." };
  }

  let text: string | null;

  try {
    text = await textForEvidence(db, item.storagePath, item.checksum);
  } catch {
    text = null;
  }

  if (text === null) {
    return { status: "pending", note: "The PDF could not be opened for checking." };
  }

  if (text.replace(/\s/g, "").length < 20) {
    return {
      status: "unreadable",
      note: "This PDF is a scan without readable text. Check the quote word for word yourself.",
    };
  }

  const match = matchQuote(quote, text);

  return match.ok
    ? { status: "verified", note: "" }
    : {
        status: "not_found",
        note: `Not found in the PDF: “${match.missing ?? ""}”. Copy the passage exactly; mark omissions with “…”.`,
      };
}

/** The bytes of a stored evidence PDF (null when missing or unreadable). */
export async function evidenceBytes(db: SupabaseClient, petitionId: string, evidenceItemId: string): Promise<Uint8Array | null> {
  const item = (await listEvidence(db, petitionId)).find((entry) => entry.id === evidenceItemId && entry.deletedAt === null);

  if (!item?.storagePath) {
    return null;
  }

  const { data, error } = await db.storage.from(serverEnv.evidenceBucket).download(item.storagePath);

  return error || !data ? null : new Uint8Array(await data.arrayBuffer());
}
