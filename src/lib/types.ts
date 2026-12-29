/**
 * Shared domain types for the EB-1A petition builder.
 *
 * These types are storage-agnostic: the same shapes are produced by the
 * Supabase data layer and consumed by the pure drafting / exhibit / document
 * engines. Keeping them decoupled from the database lets the core logic be
 * unit-tested without any infrastructure.
 */

export type Locale = "en";

export type EvidenceSource = "user_upload" | "agent_research";

export type VerificationStatus = "unverified" | "verified" | "rejected";

/**
 * A single tracked PDF in the shared evidence repository. Exhibit numbers are
 * NOT stored here; they are derived at render time from the ordered active set.
 */
export interface EvidenceItem {
  id: string;
  petitionId: string;
  /** Human-facing label shown in the exhibit index (renameable). */
  title: string;
  /** Deterministic ordering key across the whole petition. */
  orderIndex: number;
  source: EvidenceSource;
  /** Storage object path in the private bucket (never a public URL). */
  storagePath: string | null;
  mimeType: string;
  byteSize: number;
  /** SHA-256 of the file, used for de-duplication and integrity checks. */
  checksum: string | null;
  /** ISO date the underlying content was captured/exported. */
  extractionDate: string | null;
  verificationStatus: VerificationStatus;
  /** True once the file passed PDF signature + malware-scan boundary. */
  scanClean: boolean;
  /** Criterion keys this item supports (an item can back several sections). */
  criterionKeys: string[];
  /** Provenance for agent-researched items. */
  researchMeta: ResearchProvenance | null;
  deletedAt: string | null;
}

/** Provenance captured when an agent auto-fetches supporting material. */
export interface ResearchProvenance {
  sourceUrl: string;
  resolvedDomain: string;
  officialDomainVerified: boolean;
  retrievedAt: string;
  /** Exact, unaltered quotation extracted from the source. */
  quote: string;
  /** Substring of `quote` to render in bold (display emphasis only). */
  emphasisPhrase: string | null;
  query: string | null;
}

/** A criterion-specific structured row (e.g. one publication). */
export interface EvidenceRow {
  id: string;
  petitionId: string;
  criterionKey: string;
  tableKey: string;
  rowIndex: number;
  /** Field values keyed by the table schema field id. */
  values: Record<string, string>;
  /** Evidence item ids cited by this row. */
  evidenceItemIds: string[];
}

/**
 * A semantic citation: text refers to an evidence item, never to a literal
 * "Exhibit N" string. The number is resolved by the exhibit engine.
 */
export interface Citation {
  evidenceItemId: string;
}

export type DraftStatus = "empty" | "in_progress" | "ready" | "needs_review";

/** The generated write-up for one criterion/section. */
export interface SectionDraft {
  criterionKey: string;
  status: DraftStatus;
  /** Ordered content blocks that make up the rendered section. */
  blocks: DraftBlock[];
  /** Non-blocking warnings surfaced to the user before filing. */
  warnings: DraftWarning[];
  /** Prompt/template version used, for auditability. */
  generatorVersion: string;
}

export type DraftWarningLevel = "info" | "caution" | "critical";

export interface DraftWarning {
  level: DraftWarningLevel;
  message: string;
  /** Machine-readable reason, e.g. "needs_input" for blank pipeline fields. */
  code?: string;
}

export type DraftBlock =
  | {
      kind: "heading";
      level: 2 | 3 | 4;
      text: string;
      /** Outline label assigned at assembly, e.g. "(II.A)". */
      label?: string;
      /** Set false for headings that must not be numbered (e.g. "Example 1"). */
      numbered?: boolean;
    }
  | {
      kind: "paragraph";
      runs: TextRun[];
      /** "approved": the reference's icon beside a criterion's concluding sentence. */
      icon?: "approved";
      /** A logo shown beside the paragraph (journal, outlet, funder, USCIS…). */
      aside?: FigureImage;
    }
  | { kind: "table"; table: RenderTable }
  | { kind: "pullquote"; runs: TextRun[] }
  | { kind: "bullets"; items: TextRun[][] }
  | { kind: "figure"; figure: RenderFigure };

/** A figure: a chart generated from the records, or an uploaded screenshot. */
export interface RenderFigure {
  /** Semantic id; numbered "Figure N" in document order and cited with `figureRef`. */
  id: string;
  caption: string;
  chart?: ChartSpec;
  image?: FigureImage;
}

/** An uploaded PNG/JPEG kept in private storage (never an exhibit). */
export interface FigureImage {
  storagePath: string;
  /** The `figures` record row the image belongs to (used for preview URLs). */
  rowId: string;
}

/** Data for a generated chart; drawn as SVG (preview) and PNG (DOCX/PDF). */
export type ChartSpec =
  | {
      /** IV.B10: citations and RCR of the laureates' papers and mine. */
      type: "nobel";
      bars: { label: string; citations: number; rcr: number | null; mine: boolean }[];
    }
  | {
      /** V: publications and reviews per year. */
      type: "timeline";
      series: { label: string; counts: Record<string, number> }[];
    }
  | {
      /** IV.B2: the countries of the researchers who cited my work, on a world map. */
      type: "world";
      /** ISO 3166-1 alpha-2 code and the number of citing papers from that country. */
      countries: { code: string; count: number }[];
    }
  | {
      /** VI.G: publications, citations and h-index of the comparison group and me. */
      type: "peers";
      people: { name: string; affiliation: string; papers: number; citations: number; h: number; mine: boolean }[];
    };

/**
 * An inline run of text. `exhibitRef` marks a placeholder that the exhibit
 * engine replaces with the resolved "Exhibit N" (or a range) at render time.
 */
export interface TextRun {
  text: string;
  bold?: boolean;
  italic?: boolean;
  /** When set, `text` is ignored and replaced with the resolved exhibit label. */
  exhibitRef?: string[];
  /** Semantic table id; resolved to "Table N" in document order. */
  tableRef?: string;
  /**
   * With tableRef: render " [Table N]" (leading space, brackets) and render
   * nothing — instead of an error — when that table is not in the petition.
   */
  optionalRef?: boolean;
  /** Semantic figure id; resolved to "Figure N" in document order. */
  figureRef?: string;
  /**
   * Cite tables and figures together: renders " [Table 2, Figure 4]" with
   * only those that are in the petition, or nothing when none are.
   */
  optionalRefs?: { tables?: string[]; figures?: string[] };
  /** Set on resolved table/figure references so renderers can color them. */
  refKind?: "table" | "figure";
  /** Claim key; resolved to "first", "second", ... among claimed criteria. */
  ordinalRef?: string;
}

export interface RenderTable {
  /**
   * Semantic id ("reviews", "publications", ...). Tables with an id are
   * numbered in document order and can be cited with a `tableRef` run.
   */
  id?: string;
  caption?: string;
  headers: string[];
  rows: TextRun[][][];
}
