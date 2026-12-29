/**
 * Reading an institution's standing from the quoted evidence (pure, tested).
 * A Carnegie level is accepted only when the quoted classification says very
 * high or high research activity (R1/R2, or the 2025 "Research 1/2" labels);
 * a QS rank only when the quoted text gives a number.
 */

export type CarnegieLevel = "Very High Research Activity" | "High Research Activity";

export function carnegieLevel(quote: string): CarnegieLevel | null {
  const text = quote.replace(/\s+/g, " ");

  if (/\bR1\b|very high research|research 1\b|very high spending/i.test(text)) return "Very High Research Activity";
  if (/\bR2\b|high research activity|research 2\b|high spending and doctorate/i.test(text)) return "High Research Activity";

  return null;
}

/** "#21" from "University of Toronto … # 21 QS World University Rankings 2026". */
export function qsRank(quote: string): number | null {
  const text = quote.replace(/\s+/g, " ");
  const match =
    text.match(/#\s*=?\s*(\d{1,4})\b[^.]{0,60}QS World University Rankings/i) ??
    text.match(/QS World University Rankings[^.#\d]{0,60}#?\s*=?\s*(\d{1,4})\b/i) ??
    text.match(/ranked\s+(?:#\s*)?(\d{1,4})(?:st|nd|rd|th)?\b[^.]{0,60}QS/i);
  const rank = match ? Number(match[1]) : NaN;

  return Number.isFinite(rank) && rank > 0 && rank <= 1500 ? rank : null;
}

export const US_NAMES = /^(us|usa|u\.s\.a?\.?|united states( of america)?)$/i;

export function isUnitedStates(country: string): boolean {
  return US_NAMES.test(country.trim());
}
