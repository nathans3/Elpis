/**
 * Fixed quotations the templates use that are not journal research sources.
 * They come from the standard-reference library (verbatim, test-verified)
 * and the bracketed regulatory clauses.
 */
import {
  REGULATION_CLAUSES,
  approvedStandardTexts,
  getStandardQuote,
  getStandardReference,
} from "@/lib/references/standard";

export const POLICY_MANUAL_URL =
  getStandardReference("uscis_pm_criterion5")?.url ??
  "https://www.uscis.gov/policy-manual/volume-6-part-f-chapter-2";

export const POLICY_MANUAL_FUNDING_SENTENCE =
  getStandardQuote("uscis_pm_criterion5", "funding_originality")?.text ?? "";

export const AUTHORSHIP_CLAUSE = REGULATION_CLAUSES.authorship;

export const APPROVED_TEMPLATE_QUOTES: { text: string; source: string }[] =
  approvedStandardTexts().map((text) => ({ text, source: "standard" }));
