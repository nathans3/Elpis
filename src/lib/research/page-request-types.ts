/** Shared by the server and the browser (no server code). */

export const PAGES_KEY = "pages_to_save";

export type PageRequestKind =
  | "quote_page"
  | "journal_rate"
  | "scholar_rank"
  | "news_article"
  | "board_page"
  | "institution_page"
  | "scimago_page"
  | "scimago_export"
  | "reference_page";

/** Kinds filed somewhere else than "Add the PDF" (the ranking panel takes the Scimago export). */
export const UPLOAD_ELSEWHERE: Partial<Record<PageRequestKind, { label: string; anchor: string }>> = {
  scimago_export: { label: "Upload in the ranking panel", anchor: "#journal-rankings" },
};

export interface PageRequestInput {
  kind: PageRequestKind;
  /** The section it serves (criterion key), for grouping. */
  criterion: string;
  /** What to save, e.g. "About page of Cell Reports". */
  title: string;
  /** The page, or a search link when the page itself could not be found. */
  url: string;
  /** Why Elpis could not file it itself. */
  why: string;
  subjectType: string;
  subject: string;
  subjectKey: string;
  /** Sentence kinds the page should give (quote_page), e.g. ["about", "originality"]. */
  needs: string[];
  /** Sentences Elpis already expects on the page (checked word for word in the saved PDF). */
  quotes: { kind: string; quote: string; emphasis: string[] }[];
  extra?: Record<string, string>;
}

export interface PageRequest extends PageRequestInput {
  id: string;
  status: "open" | "done" | "not_found" | "dismissed";
  note?: string;
  evidenceItemId?: string;
  createdAt: string;
}
