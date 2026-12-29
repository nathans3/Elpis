import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { degrees, PDFDocument, rgb, StandardFonts, type PDFPage } from "pdf-lib";
import { serverEnv } from "@/lib/env";
import type { EvidenceItem } from "@/lib/types";
import type { ResolvedExhibit } from "@/lib/exhibits/engine";
import type { PageRange } from "./assemble";

export { formatPageRange } from "./assemble";

/**
 * The exhibit bundle: every exhibit PDF, in exhibit order, merged into one
 * file whose pages are numbered from 1 (the "Pg.no" column of the letter's
 * exhibit list). Each page is stamped "Exhibit N · Page P".
 */

export interface ExhibitFile {
  exhibit: ResolvedExhibit;
  /** null when the exhibit has no stored PDF or it could not be read. */
  doc: PDFDocument | null;
  problem: "no_file" | "unreadable" | "encrypted" | null;
}

/** Page counts are cached by file checksum: the same bytes always have the same pages. */
const pageCountCache = new Map<string, number>();
const CACHE_LIMIT = 2000;

export async function loadExhibitFiles(
  db: SupabaseClient,
  exhibits: ResolvedExhibit[],
  evidence: EvidenceItem[],
): Promise<ExhibitFile[]> {
  const byId = new Map(evidence.map((item) => [item.id, item]));
  const files: ExhibitFile[] = [];

  for (const exhibit of exhibits) {
    const item = byId.get(exhibit.evidenceItemId);

    if (!item?.storagePath) {
      files.push({ exhibit, doc: null, problem: "no_file" });
      continue;
    }

    const bytes = await db.storage
      .from(serverEnv.evidenceBucket)
      .download(item.storagePath)
      .then(async ({ data }) => (data ? new Uint8Array(await data.arrayBuffer()) : null))
      .catch(() => null);

    files.push({ exhibit, ...(await readPdf(bytes)) });
  }

  return files;
}

async function readPdf(bytes: Uint8Array | null): Promise<Pick<ExhibitFile, "doc" | "problem">> {
  if (!bytes) {
    return { doc: null, problem: "no_file" };
  }

  try {
    const doc = await PDFDocument.load(bytes, { ignoreEncryption: true, updateMetadata: false });

    if (doc.isEncrypted) {
      // Copying pages out of an encrypted PDF produces unreadable output.
      return { doc: null, problem: "encrypted" };
    }

    return doc.getPageCount() > 0 ? { doc, problem: null } : { doc: null, problem: "unreadable" };
  } catch {
    return { doc: null, problem: "unreadable" };
  }
}

/** Page ranges by evidence id, numbered from 1 in exhibit order. */
export function exhibitPageRanges(files: ExhibitFile[]): Record<string, PageRange> {
  const ranges: Record<string, PageRange> = {};
  let next = 1;

  for (const file of files) {
    // A missing PDF still takes one page: a placeholder that says what is to come.
    const count = file.doc ? file.doc.getPageCount() : 1;
    ranges[file.exhibit.evidenceItemId] = { start: next, end: next + count - 1 };
    next += count;
  }

  return ranges;
}

export function exhibitProblemMessage(file: ExhibitFile): string {
  const name = `Exhibit ${file.exhibit.number} (“${file.exhibit.title}”)`;

  switch (file.problem) {
    case "no_file":
      return `${name} has no PDF. Attach the document in the Evidence library so it can be included in the exhibit bundle.`;
    case "encrypted":
      return `${name} is a password-protected PDF. Save an unprotected copy (e.g. print it to PDF) and upload that instead.`;
    default:
      return `${name} could not be read as a PDF. Upload it again, or print it to a new PDF first.`;
  }
}

/**
 * Merge the exhibits into one PDF and stamp every page. An exhibit whose PDF
 * is missing or unreadable gets a single placeholder page, so a draft bundle
 * can always be exported and its page numbers match the letter.
 */
export async function renderExhibitBundle(files: ExhibitFile[], title: string): Promise<Buffer> {
  const bundle = await PDFDocument.create();
  bundle.setTitle(`${title} — Exhibits`);
  bundle.setCreator("Elpis");
  const font = await bundle.embedFont(StandardFonts.HelveticaBold);
  let pageNumber = 0;

  const regular = await bundle.embedFont(StandardFonts.Helvetica);

  for (const file of files) {
    if (!file.doc) {
      const page = bundle.addPage([612, 792]);
      pageNumber += 1;
      page.drawText(`Exhibit ${file.exhibit.number}`, { x: 72, y: 680, size: 20, font });
      page.drawText(file.exhibit.title.slice(0, 90), { x: 72, y: 650, size: 12, font: regular });
      page.drawText(
        file.problem === "encrypted"
          ? "This document is password-protected. Upload an unprotected copy to include it."
          : "This document is not attached yet. Add it in the Evidence library to include it.",
        { x: 72, y: 620, size: 11, font: regular, color: rgb(0.6, 0.3, 0) },
      );
      stamp(page, `Exhibit ${file.exhibit.number} · Page ${pageNumber}`, font);
      continue;
    }

    const pages = await bundle.copyPages(file.doc, file.doc.getPageIndices());

    for (const page of pages) {
      bundle.addPage(page);
      pageNumber += 1;
      stamp(page, `Exhibit ${file.exhibit.number} · Page ${pageNumber}`, font);
    }
  }

  return Buffer.from(await bundle.save());
}

/**
 * Draw the label at the visual bottom-right corner of the page, whatever its
 * /Rotate value and crop-box origin, on a white backing so it stays legible.
 */
function stamp(page: PDFPage, label: string, font: Awaited<ReturnType<PDFDocument["embedFont"]>>): void {
  const size = 9;
  const pad = 3;
  const margin = 14;
  const box = page.getCropBox();
  const angle = ((page.getRotation().angle % 360) + 360) % 360;
  const textWidth = font.widthOfTextAtSize(label, size);
  const boxWidth = textWidth + pad * 2;
  const boxHeight = size + pad * 2;
  // Visual page size (after rotation).
  const visualWidth = angle === 90 || angle === 270 ? box.height : box.width;
  // Bottom-left corner of the label box in visual coordinates.
  const vx = visualWidth - margin - boxWidth;
  const vy = margin;
  const toUser = (x: number, y: number): { x: number; y: number } => {
    switch (angle) {
      case 90:
        return { x: box.x + box.width - y, y: box.y + x };
      case 180:
        return { x: box.x + box.width - x, y: box.y + box.height - y };
      case 270:
        return { x: box.x + y, y: box.y + box.height - x };
      default:
        return { x: box.x + x, y: box.y + y };
    }
  };
  const rotate = degrees(angle);
  const origin = toUser(vx, vy);
  const textOrigin = toUser(vx + pad, vy + pad + 1.5);

  page.drawRectangle({ x: origin.x, y: origin.y, width: boxWidth, height: boxHeight, color: rgb(1, 1, 1), opacity: 0.9, rotate });
  page.drawText(label, { x: textOrigin.x, y: textOrigin.y, size, font, color: rgb(0.1, 0.1, 0.1), rotate });
}

/** Cached page counts (by checksum) for the assemble screen; no downloads. */
export function cachedPageCount(checksum: string | null): number | undefined {
  return checksum ? pageCountCache.get(checksum) : undefined;
}

export function rememberPageCounts(files: ExhibitFile[], evidence: EvidenceItem[]): void {
  const byId = new Map(evidence.map((item) => [item.id, item]));

  for (const file of files) {
    const checksum = byId.get(file.exhibit.evidenceItemId)?.checksum;

    if (file.doc && checksum) {
      if (pageCountCache.size >= CACHE_LIMIT) {
        pageCountCache.delete(pageCountCache.keys().next().value!);
      }

      pageCountCache.set(checksum, file.doc.getPageCount());
    }
  }
}
