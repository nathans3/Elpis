import { FIGURE_PLACEMENTS } from "@/lib/figures/placements";
import type { TableFieldSchema, TableSchema } from "@/lib/criteria/schema";
import { AUTHOR_ROLE_OPTIONS } from "@/lib/pipeline/author-role";

function table(
  key: string,
  captionKey: string,
  fields: TableFieldSchema[],
  minRows = 0,
  // Only the publications table holds the published article; every other
  // table names its own evidence (or none).
  evidenceKey = "evidence.none",
): TableSchema {
  return {
    key,
    captionKey,
    minRows,
    evidenceRule: {
      minPerRow: 0,
      descriptionKey: evidenceKey,
    },
    fields,
  };
}

export const PUBLICATIONS_TABLE: TableSchema = table(
  "publications",
  "tables.publications.caption",
  [
    {
      id: "pmid",
      labelKey: "fields.pmid",
      type: "pmid",
      required: false,
      hintKey: "hints.pmid",
    },
    { id: "year", labelKey: "fields.year", type: "year", required: true },
    { id: "journal", labelKey: "fields.journal", type: "text", required: true },
    {
      id: "title",
      labelKey: "fields.article_title",
      type: "textarea",
      required: true,
    },
    /** First, co-first, second, last (senior) … author, from PubMed's author list. */
    { id: "author_role", labelKey: "fields.author_role", type: "select", required: false, options: AUTHOR_ROLE_OPTIONS, hintKey: "hints.author_role" },
    // Filled from PubMed at intake (hidden bookkeeping).
    /** Number of authors on the paper (the "N" in "author 4 of N"). */
    { id: "author_count", labelKey: "fields.author_count", type: "number", required: false, hidden: true },
    /** The petitioner's position in the author list (1 = first author); the user can correct it. */
    { id: "author_position", labelKey: "fields.author_position", type: "number", required: false, hintKey: "hints.author_position" },
    /** ISSNs PubMed gives for the journal, comma-separated. */
    { id: "issn", labelKey: "fields.issn", type: "text", required: false, hidden: true },
    /** Fields Elpis filled automatically (e.g. "year,journal,title"). */
    { id: "autofilled", labelKey: "fields.autofilled", type: "text", required: false, hidden: true },
    { id: "source", labelKey: "fields.source", type: "text", required: false, hidden: true },
    { id: "needs_input", labelKey: "fields.needs_input", type: "text", required: false, hidden: true },
    /** Open-access PDF from PubMed Central: "pmc" attached, "not_open_access", "failed". */
    { id: "fulltext", labelKey: "fields.fulltext", type: "text", required: false, hidden: true },
  ],
  1,
  "evidence.publication_pdf",
);

export const PRESENTATIONS_TABLE: TableSchema = table(
  "presentations",
  "tables.presentations.caption",
  [
    { id: "year", labelKey: "fields.year", type: "year", required: true },
    {
      id: "conference",
      labelKey: "fields.conference",
      type: "text",
      required: true,
    },
    {
      id: "venue",
      labelKey: "fields.venue",
      type: "text",
      required: false,
      hintKey: "hints.venue",
    },
    {
      id: "presentation_type",
      labelKey: "fields.presentation_type",
      type: "select",
      required: false,
      options: [
        { value: "poster", label: "Poster" },
        { value: "talk", label: "Talk" },
      ],
    },
    {
      id: "abstract_title",
      labelKey: "fields.abstract_title",
      type: "textarea",
      required: true,
    },
    /** The abstract, programme page, acceptance email or award certificate (required). */
    { id: "presentation_pdf", labelKey: "fields.presentation_pdf", type: "evidence", required: true, hintKey: "hints.presentation_pdf" },
    // Read by Elpis from the evidence, never typed (checked against the PDF):
    { id: "abstract_published", labelKey: "fields.abstract_published", type: "text", required: false, hidden: true },
    { id: "award", labelKey: "fields.presentation_award", type: "text", required: false, hidden: true },
    {
      id: "award_quote",
      labelKey: "fields.award_quote",
      type: "textarea",
      required: false,
      hidden: true,
      quote: { source: { kind: "row" }, emphasisField: "award_emphasis" },
    },
    { id: "award_emphasis", labelKey: "fields.emphasis", type: "text", required: false, hidden: true },
    { id: "autofilled", labelKey: "fields.autofilled", type: "text", required: false, hidden: true },
  ],
  0,
  "evidence.presentation_pdf",
);

export const REVIEWS_TABLE: TableSchema = table(
  "manuscript_reviews",
  "tables.manuscript_reviews.caption",
  [
    { id: "year", labelKey: "fields.year", type: "year", required: true },
    { id: "journal", labelKey: "fields.journal", type: "text", required: true },
    // Often confidential: the letter then says so.
    {
      id: "manuscript_title",
      labelKey: "fields.manuscript_title",
      type: "textarea",
      required: false,
    },
    /** The journal's email confirming the review was completed (required). */
    { id: "completion_pdf", labelKey: "fields.review_completion_pdf", type: "evidence", required: true, hintKey: "hints.review_completion_pdf" },
    /** The journal's invitation to review (optional). */
    { id: "invitation_pdf", labelKey: "fields.review_invitation_pdf", type: "evidence", required: false, hintKey: "hints.review_invitation_pdf" },
    { id: "autofilled", labelKey: "fields.autofilled", type: "text", required: false, hidden: true },
  ],
  1,
  "evidence.review_confirmation",
);

export const COLLABORATIONS_TABLE: TableSchema = {
  ...table(
  "collaborations",
  "tables.collaborations.caption",
  [
    { id: "year", labelKey: "fields.year", type: "year", required: false },
    {
      id: "institution",
      labelKey: "fields.institution",
      type: "text",
      required: true,
    },
    {
      id: "description",
      labelKey: "fields.collaboration_description",
      type: "textarea",
      required: true,
    },
  ],
),
  /** Legacy: collaborations now come from PubMed co-authors; old rows are kept, not shown. */
  internal: true,
};

const MEDIA_FIELDS: TableFieldSchema[] = [
  { id: "year", labelKey: "fields.year", type: "year", required: true },
  { id: "outlet", labelKey: "fields.outlet", type: "text", required: true },
  { id: "headline", labelKey: "fields.headline", type: "textarea", required: true },
];

export const MEDIA_NOVELTY_TABLE = table(
  "media_novelty",
  "tables.media_novelty.caption",
  MEDIA_FIELDS,
);

export const MEDIA_COMMENTARY_TABLE = table(
  "media_commentary",
  "tables.media_commentary.caption",
  MEDIA_FIELDS,
);

export const CITATION_HISTORY_TABLE = table(
  "citation_history",
  "tables.citation_history.caption",
  [
    { id: "database", labelKey: "fields.citation_database", type: "text", required: true },
    { id: "count", labelKey: "fields.citation_count", type: "number", required: true },
    { id: "as_of", labelKey: "fields.as_of", type: "text", required: false },
  ],
);

export const THIRD_PARTY_USE_TABLE = table(
  "third_party_use",
  "tables.third_party_use.caption",
  [
    {
      id: "commentary",
      labelKey: "fields.commentary",
      type: "textarea",
      required: true,
    },
  ],
);

export const RCR_TABLE = table("rcr", "tables.rcr.caption", [
  { id: "paper", labelKey: "fields.article_title", type: "textarea", required: true },
  { id: "value", labelKey: "fields.rcr", type: "text", required: true },
]);

export const FCR_TABLE = table("fcr", "tables.fcr.caption", [
  { id: "paper", labelKey: "fields.article_title", type: "textarea", required: true },
  { id: "value", labelKey: "fields.fcr", type: "text", required: true },
]);

export const SEMANTIC_SCHOLAR_TABLE = table(
  "semantic_scholar",
  "tables.semantic_scholar.caption",
  [
    { id: "paper", labelKey: "fields.article_title", type: "textarea", required: true },
    {
      id: "influential",
      labelKey: "fields.influential_citations",
      type: "text",
      required: true,
    },
  ],
);

export const NOBEL_COMPARISON_TABLE = table(
  "nobel_comparison",
  "tables.nobel_comparison.caption",
  [
    { id: "laureate", labelKey: "fields.laureate", type: "text", required: true },
    { id: "year", labelKey: "fields.year", type: "year", required: true },
    { id: "citations", labelKey: "fields.citation_count", type: "number", required: true },
  ],
);

export const LEADING_INSTITUTIONS_TABLE = table(
  "leading_institutions",
  "tables.leading_institutions.caption",
  [
    { id: "year", labelKey: "fields.year", type: "year", required: false },
    {
      id: "institution",
      labelKey: "fields.institution",
      type: "text",
      required: true,
    },
    { id: "role", labelKey: "fields.role", type: "text", required: true },
  ],
);

export const FUNDING_TABLE = table("funding", "tables.funding.caption", [
  { id: "year", labelKey: "fields.year", type: "year", required: false },
  { id: "funder", labelKey: "fields.funder", type: "text", required: true },
  { id: "award", labelKey: "fields.award", type: "text", required: true },
]);

export const BEAMPLOT_TABLE = table("beamplot", "tables.beamplot.caption", [
  {
    id: "description",
    labelKey: "fields.beamplot_description",
    type: "textarea",
    required: true,
  },
]);

// --- Derived publication tables (filled by the publication pipeline) --------

/** Provenance/confidence bookkeeping shared by the PubMed-derived tables. */
const PROVENANCE_FIELDS: TableFieldSchema[] = [
  { id: "pmid", labelKey: "fields.pmid", type: "pmid", required: false, hidden: true },
  /** "pubmed" when written by the pipeline, "user" once edited by the user. */
  { id: "source", labelKey: "fields.source", type: "text", required: false, hidden: true },
  /** "high" | "low" (pipeline) or "user" (entered/confirmed by the user). */
  { id: "confidence", labelKey: "fields.confidence", type: "text", required: false, hidden: true },
  /** Comma-separated field ids the user still has to fill in. */
  { id: "needs_input", labelKey: "fields.needs_input", type: "text", required: false, hidden: true },
  /** Free-text note explaining why a field was left blank. */
  { id: "note", labelKey: "fields.note", type: "text", required: false, hidden: true },
  /**
   * Stable identity of a pipeline-generated row within its publication
   * (author position + affiliation index, or agency + grant id). Lets a re-run
   * update its own rows in place and never duplicate a row the user edited.
   */
  { id: "slot", labelKey: "fields.slot", type: "text", required: false, hidden: true },
];

/** Table 1-2: affiliation of every co-author on every publication. */
/**
 * Affiliation of all collaborators: per paper (PMID), each author with their
 * institution and country, from PubMed (completed from OpenAlex and Europe
 * PMC). Internal: stored and used by the letter (collaborations with U.S.
 * institutions), never shown to the user as a table to fill.
 */
export const PUBLICATION_AUTHORS_TABLE: TableSchema = {
  key: "publication_authors",
  captionKey: "tables.publication_authors.caption",
  internal: true,
  minRows: 0,
  evidenceRule: { minPerRow: 0, descriptionKey: "evidence.none" },
  fields: [
    {
      id: "pub_row_id",
      labelKey: "fields.pub_no",
      type: "publication",
      required: true,
    },
    { id: "author", labelKey: "fields.author", type: "text", required: true },
    {
      id: "affiliation",
      labelKey: "fields.affiliation",
      type: "text",
      required: false,
    },
    { id: "country", labelKey: "fields.country", type: "text", required: false },
    /** Author order within the paper (1-based), for stable sorting. */
    { id: "position", labelKey: "fields.position", type: "number", required: false, hidden: true },
    /** Full PubMed affiliation string the institution was extracted from. */
    { id: "affiliation_full", labelKey: "fields.affiliation_full", type: "textarea", required: false, hidden: true },
    /** "yes" when this author is the petitioner (excluded from collaborators). */
    { id: "is_client", labelKey: "fields.is_client", type: "text", required: false, hidden: true },
    /** "yes" when PubMed marks equal contribution (co-first / co-last). */
    { id: "equal_contrib", labelKey: "fields.equal_contrib", type: "text", required: false, hidden: true },
    { id: "author_count", labelKey: "fields.author_count", type: "number", required: false, hidden: true },
    ...PROVENANCE_FIELDS,
  ],
};

/** Table 1-3: grants / funding agencies acknowledged on each publication. */
export const PUBLICATION_GRANTS_TABLE: TableSchema = {
  key: "publication_grants",
  captionKey: "tables.publication_grants.caption",
  minRows: 0,
  evidenceRule: { minPerRow: 0, descriptionKey: "evidence.none" },
  fields: [
    {
      id: "pub_row_id",
      labelKey: "fields.pub_no",
      type: "publication",
      required: true,
    },
    { id: "grant_no", labelKey: "fields.grant_no", type: "text", required: false },
    { id: "agency", labelKey: "fields.funding_agency", type: "text", required: true },
    { id: "country", labelKey: "fields.country", type: "text", required: false },
    ...PROVENANCE_FIELDS,
  ],
};

/**
 * Best valid Scimago (SJR) ranking for each unique journal. Rank and total are
 * stored as raw numbers; the percentage is always computed from them so it can
 * never drift from the evidence.
 */
export const JOURNAL_RANKINGS_TABLE: TableSchema = {
  key: "journal_rankings",
  captionKey: "tables.journal_rankings.caption",
  minRows: 0,
  evidenceRule: { minPerRow: 0, descriptionKey: "evidence.scimago_pdf" },
  fields: [
    { id: "journal", labelKey: "fields.journal", type: "text", required: true },
    { id: "issn", labelKey: "fields.issn", type: "text", required: false },
    { id: "category", labelKey: "fields.scimago_category", type: "text", required: false },
    { id: "year", labelKey: "fields.year", type: "year", required: false },
    { id: "rank", labelKey: "fields.rank", type: "number", required: false },
    { id: "total", labelKey: "fields.total_journals", type: "number", required: false },
    { id: "scimago_url", labelKey: "fields.scimago_url", type: "url", required: false },
    /** Normalized journal key linking back to Table 1-1. */
    { id: "journal_key", labelKey: "fields.journal_key", type: "text", required: false, hidden: true },
    { id: "area", labelKey: "fields.scimago_area", type: "text", required: false, hidden: true },
    /** "auto" (pipeline), "csv" (computed from an uploaded export), "manual". */
    { id: "method", labelKey: "fields.method", type: "text", required: false, hidden: true },
    /** "ok" | "blocked" | "not_found" | "needs_input". */
    { id: "status", labelKey: "fields.status", type: "text", required: false, hidden: true },
    /** JSON list of every category checked, for auditability. */
    { id: "candidates", labelKey: "fields.candidates", type: "textarea", required: false, hidden: true },
    { id: "source", labelKey: "fields.source", type: "text", required: false, hidden: true },
    { id: "note", labelKey: "fields.note", type: "text", required: false, hidden: true },
    // Google Scholar Metrics (scholar job): category, position and the captured category page.
    { id: "gs_category", labelKey: "fields.gs_category", type: "text", required: false, hidden: true },
    { id: "gs_rank", labelKey: "fields.gs_rank", type: "number", required: false, hidden: true },
    { id: "gs_evidence", labelKey: "fields.gs_evidence", type: "evidence", required: false, hidden: true },
  ],
};

// --- Shared records (entered once, reused by every section) -----------------

const NO_ROW_EVIDENCE = { minPerRow: 0, descriptionKey: "evidence.none" };

/**
 * One profile per journal the petitioner published in, reviewed for, or
 * serves on the board of. Created automatically from the intake tables; the
 * user adds the facts later sections cite (acceptance rate, Google Scholar
 * rank, ...). Quotes about the journal live in the quote registry.
 */
export const JOURNAL_PROFILES_TABLE: TableSchema = {
  key: "journal_profiles",
  captionKey: "tables.journal_profiles.caption",
  minRows: 0,
  evidenceRule: NO_ROW_EVIDENCE,
  fields: [
    { id: "journal", labelKey: "fields.journal", type: "text", required: true },
    { id: "publisher", labelKey: "fields.publisher", type: "text", required: false, hintKey: "hints.publisher" },
    { id: "issn", labelKey: "fields.issn", type: "text", required: false },
    { id: "acceptance_rate", labelKey: "fields.acceptance_rate", type: "number", required: false, hintKey: "hints.acceptance_rate" },
    { id: "acceptance_from_rejection", labelKey: "fields.acceptance_from_rejection", type: "boolean", required: false },
    { id: "acceptance_evidence", labelKey: "fields.acceptance_evidence", type: "evidence", required: false },
    { id: "gs_category", labelKey: "fields.gs_category", type: "text", required: false },
    { id: "gs_rank", labelKey: "fields.gs_rank", type: "number", required: false },
    { id: "gs_evidence", labelKey: "fields.gs_evidence", type: "evidence", required: false },
    { id: "logo", labelKey: "fields.logo", type: "image", required: false, hintKey: "hints.journal_logo" },
    { id: "impact_factor", labelKey: "fields.impact_factor", type: "text", required: false },
    { id: "journal_key", labelKey: "fields.journal_key", type: "text", required: false, hidden: true },
    /** Comma list of "published", "reviewed", "board". */
    { id: "roles", labelKey: "fields.roles", type: "text", required: false, hidden: true },
    { id: "source", labelKey: "fields.source", type: "text", required: false, hidden: true },
  ],
};

/** Publishers (e.g. MDPI) whose reviewer-selection criteria are cited. */
export const PUBLISHER_PROFILES_TABLE: TableSchema = {
  key: "publisher_profiles",
  captionKey: "tables.publisher_profiles.caption",
  minRows: 0,
  evidenceRule: NO_ROW_EVIDENCE,
  fields: [
    { id: "publisher", labelKey: "fields.publisher", type: "text", required: true },
    { id: "reviewer_certificate", labelKey: "fields.reviewer_certificate", type: "evidence", required: false, hintKey: "hints.reviewer_certificate" },
    { id: "publisher_key", labelKey: "fields.publisher_key", type: "text", required: false, hidden: true },
    { id: "source", labelKey: "fields.source", type: "text", required: false, hidden: true },
  ],
};

export const CARNEGIE_OPTIONS = [
  { value: "", label: "—" },
  { value: "Very High Research Activity", label: "Very High Research Activity (R1)" },
  { value: "High Research Activity", label: "High Research Activity (R2)" },
];

/** Institutions cited for standing: the employer and comparison peers. */
export const INSTITUTIONS_TABLE: TableSchema = {
  key: "institutions",
  captionKey: "tables.institutions.caption",
  minRows: 0,
  evidenceRule: NO_ROW_EVIDENCE,
  fields: [
    { id: "institution", labelKey: "fields.institution", type: "text", required: true },
    { id: "country", labelKey: "fields.country", type: "text", required: false },
    { id: "carnegie", labelKey: "fields.carnegie", type: "select", required: false, options: CARNEGIE_OPTIONS, hintKey: "hints.carnegie" },
    { id: "carnegie_evidence", labelKey: "fields.carnegie_evidence", type: "evidence", required: false },
    { id: "world_ranking", labelKey: "fields.world_ranking", type: "text", required: false, hintKey: "hints.world_ranking" },
    { id: "ranking_evidence", labelKey: "fields.ranking_evidence", type: "evidence", required: false },
    { id: "logo", labelKey: "fields.logo", type: "image", required: false, hintKey: "hints.institution_logo" },
    { id: "institution_key", labelKey: "fields.institution_key", type: "text", required: false, hidden: true },
    /** Comma list of "employer", "peer". */
    { id: "roles", labelKey: "fields.roles", type: "text", required: false, hidden: true },
    { id: "source", labelKey: "fields.source", type: "text", required: false, hidden: true },
  ],
};

/**
 * Every position on the CV, current and past (VI.A). Filled from the CV when
 * it is read; the user edits a row only if the reading got it wrong.
 */
export const EMPLOYMENT_HISTORY_TABLE: TableSchema = {
  key: "employment_history",
  captionKey: "tables.employment_history.caption",
  minRows: 0,
  evidenceRule: NO_ROW_EVIDENCE,
  fields: [
    { id: "employer", labelKey: "fields.employer", type: "text", required: true },
    { id: "title", labelKey: "fields.job_title", type: "text", required: false },
    { id: "start", labelKey: "fields.start_year", type: "text", required: false },
    { id: "end", labelKey: "fields.end_year", type: "text", required: false, hintKey: "hints.end_year" },
    { id: "country", labelKey: "fields.country", type: "text", required: false },
    { id: "current", labelKey: "fields.current_position", type: "boolean", required: false },
    { id: "source", labelKey: "fields.source", type: "text", required: false, hidden: true },
  ],
};

export const QUOTE_SUBJECT_OPTIONS = [
  { value: "journal", label: "Journal" },
  { value: "conference", label: "Conference" },
  { value: "publisher", label: "Publisher" },
  { value: "institution", label: "Institution" },
  { value: "outlet", label: "News outlet" },
  { value: "publication", label: "My publication" },
  { value: "decision", label: "Prior USCIS decision" },
  { value: "fellowship", label: "Fellowship / funder" },
  { value: "other", label: "Other" },
];

export const QUOTE_KIND_OPTIONS = [
  { value: "about", label: "About / description" },
  { value: "originality", label: "Accepts only original work" },
  { value: "significance", label: "Accepts only significant work" },
  { value: "expert_review", label: "Reviewed by experts" },
  { value: "reviewer_criteria", label: "Reviewer selection criteria" },
  { value: "readership", label: "Readership / reach" },
  { value: "acclaim", label: "Acclaim for my work" },
  { value: "novelty", label: "Novelty of my work" },
  { value: "finding", label: "Officer's finding" },
  { value: "other", label: "Other" },
];

/**
 * Every quoted passage in the petition. A quote must be copied verbatim from
 * the evidence PDF it cites; omissions are written as "…". On save, Elpis
 * checks each fragment against the PDF's text.
 */
export const QUOTES_TABLE: TableSchema = {
  key: "quotes",
  captionKey: "tables.quotes.caption",
  minRows: 0,
  evidenceRule: NO_ROW_EVIDENCE,
  fields: [
    { id: "subject_type", labelKey: "fields.subject_type", type: "select", required: true, options: QUOTE_SUBJECT_OPTIONS },
    { id: "subject", labelKey: "fields.subject", type: "text", required: true, hintKey: "hints.quote_subject" },
    { id: "kind", labelKey: "fields.quote_kind", type: "select", required: true, options: QUOTE_KIND_OPTIONS },
    { id: "quote", labelKey: "fields.quote", type: "textarea", required: true, hintKey: "hints.quote" },
    { id: "emphasis", labelKey: "fields.emphasis", type: "text", required: false, hintKey: "hints.emphasis" },
    { id: "source_evidence", labelKey: "fields.source_evidence", type: "evidence", required: true },
    { id: "subject_key", labelKey: "fields.subject_key", type: "text", required: false, hidden: true },
    /** "verified" | "not_found" | "unreadable" | "pending". */
    { id: "verification", labelKey: "fields.verification", type: "text", required: false, hidden: true },
    { id: "verification_note", labelKey: "fields.note", type: "text", required: false, hidden: true },
  ],
};

// --- Part 1 records (Phase B) --------------------------------------------------

/** Editorial board appointments (II.B). The row's PDF is the appointment. */
export const EDITORIAL_BOARDS_TABLE: TableSchema = {
  key: "editorial_boards",
  captionKey: "tables.editorial_boards.caption",
  minRows: 0,
  evidenceRule: { minPerRow: 0, descriptionKey: "evidence.editorial_appointment" },
  fields: [
    { id: "journal", labelKey: "fields.journal", type: "text", required: true },
    /**
     * The board's name as the journal prints it ("Editorial Board",
     * "Editorial Review Board"): read by Elpis from the board page or the
     * appointment email, never typed.
     */
    { id: "role", labelKey: "fields.board_role", type: "text", required: false, hidden: true },
    /** Where Elpis found the petitioner listed (filed as the row's exhibit). */
    { id: "board_page_url", labelKey: "fields.source_url", type: "text", required: false, hidden: true },
    /** "elpis" (found online) | "user" (uploaded email or page). */
    { id: "found_by", labelKey: "fields.source", type: "text", required: false, hidden: true },
    /** "found" | "not_found" | "" (not searched yet). */
    { id: "board_status", labelKey: "fields.status", type: "text", required: false, hidden: true },
    { id: "board_note", labelKey: "fields.note", type: "text", required: false, hidden: true },
    /** Legacy free text from before the quotation registry. */
    { id: "journal_scope", labelKey: "fields.journal_scope", type: "textarea", required: false, hidden: true },
  ],
};

export const PRIOR_FINDING_KINDS = [
  { value: "meets_criterion", label: "Officer found I met this criterion" },
  { value: "publication_originality", label: "Publication alone may show originality" },
  { value: "letters_novelty", label: "Letters reflect the novelty of my work" },
  { value: "acceptance_originality", label: "Accepted research offers new information" },
  { value: "partial_acknowledgment", label: "Officer acknowledged part of this criterion" },
  { value: "other_approval", label: "Another petition was approved (e.g. NIW)" },
];

/** Where a prior-decision finding is used in the letter. */
export const PRIOR_FINDING_CRITERIA = [
  { value: "judging", label: "Judging the work of others" },
  { value: "original_contributions", label: "Original contributions" },
  { value: "major_significance", label: "Contributions of major significance" },
  { value: "authorship", label: "Authorship of scholarly articles" },
  { value: "sustained_acclaim", label: "Sustained acclaim" },
  { value: "top_of_field", label: "Top of the field" },
  { value: "prospective_benefit", label: "Benefit to the United States" },
  { value: "other", label: "Other criterion" },
];

/** Letters of recommendation submitted with the petition (one PDF each). */
export const RECOMMENDATION_LETTERS_TABLE: TableSchema = {
  key: "recommendation_letters",
  captionKey: "tables.recommendation_letters.caption",
  /** Every petition needs at least one letter. */
  minRows: 1,
  evidenceRule: { minPerRow: 1, descriptionKey: "evidence.recommendation_letter" },
  fields: [
    { id: "writer_name", labelKey: "fields.writer_name", type: "text", required: true },
    { id: "writer_title", labelKey: "fields.writer_title", type: "text", required: false },
    { id: "writer_institution", labelKey: "fields.writer_institution", type: "text", required: false },
    {
      id: "relationship",
      labelKey: "fields.writer_relationship",
      type: "select",
      required: false,
      hintKey: "hints.writer_relationship",
      options: [
        { value: "independent", label: "Independent expert (never worked with me)" },
        { value: "collaborator", label: "Collaborator or co-author" },
        { value: "supervisor", label: "Supervisor or mentor" },
      ],
    },
    // The writer's own words about the work, quoted in the letter (IV.B):
    // picked from the signed letter and checked against it word for word.
    {
      id: "quote",
      labelKey: "fields.letter_quote",
      type: "textarea",
      required: false,
      hintKey: "hints.letter_quote",
      quote: { source: { kind: "row" }, emphasisField: "quote_emphasis" },
    },
    { id: "quote_emphasis", labelKey: "fields.emphasis", type: "text", required: false, hidden: true },
    {
      id: "quote_2",
      labelKey: "fields.letter_quote_2",
      type: "textarea",
      required: false,
      quote: { source: { kind: "row" }, emphasisField: "quote_2_emphasis" },
    },
    { id: "quote_2_emphasis", labelKey: "fields.emphasis", type: "text", required: false, hidden: true },
    { id: "autofilled", labelKey: "fields.autofilled", type: "text", required: false, hidden: true },
  ],
};

/** Earlier USCIS decisions on the petitioner (each with its own officer). */
export const PRIOR_PETITIONS_TABLE: TableSchema = {
  key: "prior_petitions",
  captionKey: "tables.prior_petitions.caption",
  minRows: 0,
  evidenceRule: { minPerRow: 1, descriptionKey: "evidence.prior_decision" },
  fields: [
    {
      id: "form",
      labelKey: "fields.prior_form",
      type: "select",
      required: false,
      options: [
        { value: "I-140 EB-1A", label: "I-140, EB-1A (extraordinary ability)" },
        { value: "I-140 EB-2 NIW", label: "I-140, EB-2 national interest waiver" },
        { value: "I-140 EB-1B", label: "I-140, EB-1B (outstanding researcher)" },
        { value: "other", label: "Other" },
      ],
    },
    { id: "receipt_number", labelKey: "fields.receipt_number", type: "text", required: false, hintKey: "hints.receipt_number" },
    { id: "decision_date", labelKey: "fields.decision_date", type: "date", required: false },
    {
      id: "outcome",
      labelKey: "fields.prior_outcome",
      type: "select",
      required: false,
      options: [
        { value: "approved", label: "Approved" },
        { value: "denied", label: "Denied" },
        { value: "rfe", label: "Request for evidence" },
      ],
    },
    { id: "officer_id", labelKey: "fields.prior_officer_id", type: "text", required: false, hintKey: "hints.prior_officer_id" },
    { id: "autofilled", labelKey: "fields.autofilled", type: "text", required: false, hidden: true },
  ],
};

/**
 * Findings quoted from a previous USCIS decision (II.C, III.C, IV.A3). The
 * quotes are checked against the decision PDF in the shared record.
 */
export const PRIOR_FINDINGS_TABLE: TableSchema = {
  key: "prior_findings",
  captionKey: "tables.prior_findings.caption",
  minRows: 0,
  evidenceRule: { minPerRow: 0, descriptionKey: "evidence.none" },
  fields: [
    {
      id: "criterion",
      labelKey: "fields.finding_criterion",
      type: "select",
      required: true,
      options: PRIOR_FINDING_CRITERIA,
    },
    { id: "kind", labelKey: "fields.finding_kind", type: "select", required: true, options: PRIOR_FINDING_KINDS, hintKey: "hints.finding_kind" },
    /** The criterion as the officer headed it (e.g. "8 C.F.R. § 204.5(h)(3)(iv)"), for the block quote. */
    { id: "officer_heading", labelKey: "fields.officer_heading", type: "text", required: false, hidden: true },
    /** Which decision PDF the quote is from; "elpis" when read automatically. */
    { id: "decision_evidence", labelKey: "fields.source_evidence", type: "text", required: false, hidden: true },
    { id: "source", labelKey: "fields.source", type: "text", required: false, hidden: true },
    {
      id: "quote",
      labelKey: "fields.quote",
      type: "textarea",
      required: true,
      hintKey: "hints.quote",
      quote: { source: { kind: "prior_decision" }, emphasisField: "emphasis" },
    },
    { id: "emphasis", labelKey: "fields.emphasis", type: "text", required: false, hintKey: "hints.emphasis" },
  ],
};

/**
 * News coverage of a publication. Shared by IV.A1 (novelty) and IV.B1
 * (commentary). The row's PDF is the article.
 */
export const MEDIA_COVERAGE_TABLE: TableSchema = {
  key: "media_coverage",
  captionKey: "tables.media_coverage.caption",
  minRows: 0,
  evidenceRule: { minPerRow: 0, descriptionKey: "evidence.media_article" },
  fields: [
    { id: "pub_row_id", labelKey: "fields.pub_no", type: "publication", required: true },
    { id: "outlet", labelKey: "fields.outlet", type: "text", required: true },
    { id: "headline", labelKey: "fields.headline", type: "textarea", required: true },
    {
      id: "novelty_quote",
      labelKey: "fields.novelty_quote",
      type: "textarea",
      required: false,
      hintKey: "hints.novelty_quote",
      quote: { source: { kind: "row" }, emphasisField: "novelty_emphasis" },
    },
    { id: "novelty_emphasis", labelKey: "fields.emphasis", type: "text", required: false, hintKey: "hints.emphasis" },
    {
      id: "acclaim_quote",
      labelKey: "fields.acclaim_quote",
      type: "textarea",
      required: false,
      hintKey: "hints.acclaim_quote",
      quote: { source: { kind: "row" }, emphasisField: "acclaim_emphasis" },
    },
    { id: "acclaim_emphasis", labelKey: "fields.emphasis", type: "text", required: false },
    {
      id: "readership_quote",
      labelKey: "fields.readership_quote",
      type: "textarea",
      required: false,
      hintKey: "hints.readership_quote",
      quote: { source: { kind: "field", fieldId: "readership_evidence" } },
    },
    { id: "readership_evidence", labelKey: "fields.readership_evidence", type: "evidence", required: false },
    { id: "featured", labelKey: "fields.featured", type: "boolean", required: false, hintKey: "hints.featured" },
    { id: "outlet_logo", labelKey: "fields.logo", type: "image", required: false, hintKey: "hints.outlet_logo" },
    {
      id: "excerpt",
      labelKey: "fields.excerpt",
      type: "textarea",
      required: false,
      hintKey: "hints.excerpt",
      quote: { source: { kind: "row" }, emphasisField: "excerpt_emphasis" },
    },
    { id: "excerpt_emphasis", labelKey: "fields.emphasis", type: "text", required: false },
  ],
};

// --- Major significance records (Phase C) -----------------------------------------

/** How many outlets covered a publication (e.g. from Altmetric), with the list as evidence. */
export const MEDIA_SUMMARIES_TABLE: TableSchema = {
  key: "media_summaries",
  captionKey: "tables.media_summaries.caption",
  minRows: 0,
  evidenceRule: { minPerRow: 0, descriptionKey: "evidence.media_list" },
  fields: [
    { id: "pub_row_id", labelKey: "fields.pub_no", type: "publication", required: true },
    { id: "outlet_count", labelKey: "fields.outlet_count", type: "number", required: true },
  ],
};

/** Works by others that cite and build on the petitioner's research (IV.B3). */
export const CITING_WORKS_TABLE: TableSchema = {
  key: "citing_works",
  captionKey: "tables.citing_works.caption",
  minRows: 0,
  evidenceRule: { minPerRow: 0, descriptionKey: "evidence.citing_work" },
  fields: [
    { id: "pub_row_id", labelKey: "fields.pub_no", type: "publication", required: true },
    { id: "commentary", labelKey: "fields.commentary", type: "text", required: true, hintKey: "hints.commentary" },
    {
      id: "excerpt",
      labelKey: "fields.citing_excerpt",
      type: "textarea",
      required: false,
      hintKey: "hints.citing_excerpt",
      quote: { source: { kind: "row" }, emphasisField: "excerpt_emphasis" },
    },
    { id: "excerpt_emphasis", labelKey: "fields.emphasis", type: "text", required: false },
    // Filled by the citations job (results only; never typed by the user).
    { id: "narrative", labelKey: "fields.narrative", type: "textarea", required: false, hidden: true },
    { id: "times_cited", labelKey: "fields.times_cited", type: "number", required: false, hidden: true },
    { id: "sections", labelKey: "fields.sections", type: "text", required: false, hidden: true },
    { id: "how_used", labelKey: "fields.how_used", type: "text", required: false, hidden: true },
    { id: "relevance", labelKey: "fields.relevance", type: "number", required: false, hidden: true },
    { id: "featured", labelKey: "fields.featured", type: "text", required: false, hidden: true },
    { id: "affiliations", labelKey: "fields.affiliations", type: "text", required: false, hidden: true },
    { id: "countries", labelKey: "fields.countries", type: "text", required: false, hidden: true },
    { id: "citing_key", labelKey: "fields.citing_key", type: "text", required: false, hidden: true },
    { id: "citing_title", labelKey: "fields.title", type: "text", required: false, hidden: true },
    { id: "citing_journal", labelKey: "fields.journal", type: "text", required: false, hidden: true },
    { id: "citing_year", labelKey: "fields.year", type: "text", required: false, hidden: true },
    { id: "source", labelKey: "fields.source", type: "text", required: false, hidden: true },
    // The exhibit is an excerpt; the whole article stays in the library ("" = filed in full).
    { id: "full_text_evidence", labelKey: "fields.full_text_evidence", type: "text", required: false, hidden: true },
    { id: "excerpt_checked", labelKey: "fields.source", type: "text", required: false, hidden: true },
  ],
};

/** A paper singled out among many search results (IV.B6). */
export const SELECTIVE_RECOGNITIONS_TABLE: TableSchema = {
  key: "selective_recognitions",
  captionKey: "tables.selective_recognitions.caption",
  minRows: 0,
  evidenceRule: { minPerRow: 0, descriptionKey: "evidence.none" },
  fields: [
    { id: "pub_row_id", labelKey: "fields.pub_no", type: "publication", required: true },
    { id: "keyword", labelKey: "fields.search_keyword", type: "text", required: true },
    { id: "results_count", labelKey: "fields.results_count", type: "number", required: true },
    { id: "search_evidence", labelKey: "fields.search_evidence", type: "evidence", required: true },
    { id: "authors", labelKey: "fields.highlighting_authors", type: "text", required: true, hintKey: "hints.highlighting_authors" },
    { id: "selected_count", labelKey: "fields.selected_count", type: "number", required: true },
    {
      id: "quote",
      labelKey: "fields.highlight_quote",
      type: "textarea",
      required: false,
      hintKey: "hints.quote",
      quote: { source: { kind: "field", fieldId: "highlight_evidence" }, emphasisField: "quote_emphasis" },
    },
    { id: "quote_emphasis", labelKey: "fields.emphasis", type: "text", required: false },
    { id: "highlight_evidence", labelKey: "fields.highlight_evidence", type: "evidence", required: true },
  ],
};

export const FCR_ACCLAIM_OPTIONS = [
  { value: "", label: "—" },
  { value: "extremely highly cited", label: "Extremely highly cited" },
  { value: "highly cited", label: "Highly cited" },
];

/**
 * Citation metrics per publication. RCR and citations come from NIH iCite,
 * influential citations from Semantic Scholar (fetched by PMID); FCR is
 * entered from Dimensions. "Matches my printout" stops automatic refreshes.
 */
export const PUBLICATION_METRICS_TABLE: TableSchema = {
  key: "publication_metrics",
  captionKey: "tables.publication_metrics.caption",
  minRows: 0,
  evidenceRule: { minPerRow: 0, descriptionKey: "evidence.none" },
  fields: [
    { id: "pub_row_id", labelKey: "fields.pub_no", type: "publication", required: true },
    { id: "rcr", labelKey: "fields.rcr", type: "number", required: false },
    { id: "citations", labelKey: "fields.citation_count", type: "number", required: false },
    { id: "influential", labelKey: "fields.influential_citations", type: "number", required: false },
    { id: "fcr", labelKey: "fields.fcr", type: "number", required: false },
    { id: "fcr_acclaim", labelKey: "fields.fcr_acclaim", type: "select", required: false, options: FCR_ACCLAIM_OPTIONS },
    { id: "fcr_evidence", labelKey: "fields.fcr_evidence", type: "evidence", required: false },
    {
      id: "fcr_quote",
      labelKey: "fields.fcr_quote",
      type: "textarea",
      required: false,
      hintKey: "hints.fcr_quote",
      quote: { source: { kind: "field", fieldId: "fcr_evidence" } },
    },
    { id: "beamplot_percentile", labelKey: "fields.beamplot_percentile", type: "number", required: false, hintKey: "hints.beamplot_percentile" },
    // Filled by the dimensions and citations jobs (results only).
    { id: "fcr_source", labelKey: "fields.source", type: "text", required: false, hidden: true },
    { id: "percentile_source", labelKey: "fields.source", type: "text", required: false, hidden: true },
    { id: "locked", labelKey: "fields.metrics_locked", type: "boolean", required: false, hintKey: "hints.metrics_locked" },
    { id: "metrics_as_of", labelKey: "fields.metrics_as_of", type: "date", required: false, hidden: true },
    { id: "source", labelKey: "fields.source", type: "text", required: false, hidden: true },
  ],
};

/** Papers by Nobel laureates in the comparison year and field (IV.B10). */
export const NOBEL_PAPERS_TABLE: TableSchema = {
  key: "nobel_papers",
  captionKey: "tables.nobel_papers.caption",
  minRows: 0,
  evidenceRule: { minPerRow: 0, descriptionKey: "evidence.none" },
  fields: [
    { id: "laureate", labelKey: "fields.laureate", type: "text", required: true },
    { id: "pmid", labelKey: "fields.pmid", type: "pmid", required: true },
    { id: "journal", labelKey: "fields.journal", type: "text", required: false },
    { id: "citations", labelKey: "fields.citation_count", type: "number", required: false },
    { id: "rcr", labelKey: "fields.rcr", type: "number", required: false },
    { id: "locked", labelKey: "fields.metrics_locked", type: "boolean", required: false, hintKey: "hints.metrics_locked" },
    { id: "source", labelKey: "fields.source", type: "text", required: false, hidden: true },
    { id: "title", labelKey: "fields.title", type: "text", required: false, hidden: true },
  ],
};

// --- Part 2 records (Phase D) -------------------------------------------------------

/** Researchers whose profiles are compared with the petitioner's (VI.G). */
export const PEERS_TABLE: TableSchema = {
  key: "peers",
  captionKey: "tables.peers.caption",
  minRows: 0,
  evidenceRule: { minPerRow: 0, descriptionKey: "evidence.none" },
  fields: [
    { id: "name", labelKey: "fields.peer_name", type: "text", required: true },
    { id: "title", labelKey: "fields.peer_title", type: "text", required: false, hintKey: "hints.peer_title" },
    { id: "institution", labelKey: "fields.institution", type: "text", required: true },
    { id: "country", labelKey: "fields.country", type: "text", required: true, hintKey: "hints.peer_country" },
    { id: "papers", labelKey: "fields.paper_count", type: "number", required: true },
    { id: "citations", labelKey: "fields.citation_count", type: "number", required: true },
    { id: "h_index", labelKey: "fields.h_index", type: "number", required: true },
    // Filled by the peers job (OpenAlex author id; source "elpis").
    { id: "openalex_id", labelKey: "fields.source", type: "text", required: false, hidden: true },
    { id: "source", labelKey: "fields.source", type: "text", required: false, hidden: true },
  ],
};

/**
 * Screenshot figures (e.g. a media-attention map, a citation world map),
 * each placed in a named spot of the letter and numbered with the charts.
 */
export const FIGURES_TABLE: TableSchema = {
  key: "figures",
  captionKey: "tables.figures.caption",
  minRows: 0,
  evidenceRule: { minPerRow: 0, descriptionKey: "evidence.none" },
  fields: [
    {
      id: "placement",
      labelKey: "fields.figure_placement",
      type: "select",
      required: true,
      options: FIGURE_PLACEMENTS.map((entry) => ({ value: entry.value, label: entry.label })),
    },
    { id: "caption", labelKey: "fields.figure_caption", type: "text", required: true, hintKey: "hints.figure_caption" },
    { id: "image", labelKey: "fields.figure_image", type: "image", required: true, hintKey: "hints.figure_image" },
  ],
};
