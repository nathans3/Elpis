/**
 * Centralized environment access with safe defaults. Public values may be read
 * in the browser; server-only values must never be imported into client code.
 */

export const publicEnv = {
  supabaseUrl: process.env.NEXT_PUBLIC_SUPABASE_URL ?? "",
  supabaseAnonKey: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "",
};

export function isSupabaseConfigured(): boolean {
  const url = publicEnv.supabaseUrl;
  const key = publicEnv.supabaseAnonKey;

  if (url.length === 0 || key.length === 0) {
    return false;
  }

  if (url.includes("your-project") || key.includes("your-anon")) {
    return false;
  }

  return true;
}

export const serverEnv = {
  serviceRoleKey: process.env.SUPABASE_SERVICE_ROLE_KEY ?? "",
  evidenceBucket: process.env.SUPABASE_EVIDENCE_BUCKET ?? "evidence",
  maxEvidenceBytes: Number(process.env.MAX_EVIDENCE_BYTES ?? "26214400"),
  researchMaxJournals: Number(process.env.RESEARCH_MAX_JOURNALS ?? "8"),
  researchProvider: process.env.RESEARCH_PROVIDER ?? "offline",
  /** PubMed enrichment of co-authors/affiliations/grants: "pubmed" or "off". */
  pubmedProvider: process.env.PUBMED_PROVIDER ?? "pubmed",
  /** Optional NCBI API key (raises the E-utilities rate limit). */
  pubmedApiKey: process.env.PUBMED_API_KEY ?? "",
  /** Automatic Scimago lookup: "scimago" or "off" (manual upload only). */
  rankingProvider: process.env.RANKING_PROVIDER ?? "scimago",
  /** Print ranking pages to PDF with headless Chromium: "playwright" or "off". */
  rankingCapture: process.env.RANKING_CAPTURE ?? "playwright",
  /** Fill logos from Wikipedia/Wikidata after each pipeline run: "auto" or "off". */
  logoLookup: process.env.LOGO_LOOKUP ?? "auto",
  /** Citing-work counts and suggestions from OpenAlex: "openalex" or "off". */
  openalexProvider: process.env.OPENALEX_PROVIDER ?? "openalex",
  /** Contact sent to NCBI with E-utilities requests (an app mailbox), optional. */
  pubmedEmail: process.env.PUBMED_EMAIL ?? "",
};
