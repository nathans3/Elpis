import { normalizeText } from "@/lib/pipeline/text";

/**
 * A journal's position on a printed Google Scholar Metrics top-20 page
 * (pure, tested): the number printed before its name, followed by its
 * h5-index ("5. Cells 63 89"), so "Cell" never matches "Cell Reports".
 */
export function scholarPosition(pageText: string, journal: string): number | null {
  const text = normalizeText(pageText);
  // Google Scholar keeps a leading "The" ("The Journal of Immunology") that the record may not, or the reverse.
  const name = normalizeText(journal).replace(/^the\s+/, "");

  if (!name) return null;

  const pattern = new RegExp(`(?:^|\\s)(\\d{1,2})\\s+(?:the\\s+)?${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\s+\\d`);
  const match = text.match(pattern);
  const position = match ? Number(match[1]) : NaN;

  return Number.isFinite(position) && position >= 1 && position <= 20 ? position : null;
}
