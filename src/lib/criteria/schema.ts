/**
 * Declarative schema types for criterion agents.
 *
 * Every EB-1A section is described by data, not bespoke code. A criterion
 * declares the structured tables, free-form inputs, required evidence, research
 * tasks, and the completion rules its agent enforces. Shared UI and the
 * drafting engine read these declarations, so a new criterion can be added
 * without touching the core data model, exhibit engine, or renderer.
 */

export type FieldType =
  | "text"
  | "textarea"
  | "year"
  | "number"
  | "url"
  /** PubMed identifier: digits only. */
  | "pmid"
  /** Reference to a publication row id (rendered as a "Pub No." picker). */
  | "publication"
  /** One evidence item id (an exhibit slot): picker + upload. */
  | "evidence"
  /** One value from a fixed list (`options`). */
  | "select"
  /** "yes" or "" (rendered as a checkbox). */
  | "boolean"
  /** ISO date (YYYY-MM-DD). */
  | "date"
  /** E-mail address. */
  | "email"
  /** A PNG/JPEG figure screenshot in private storage (not an exhibit). */
  | "image";

export interface FieldOption {
  value: string;
  /** English label (the petition and its inputs are English-only). */
  label: string;
}

export interface TableFieldSchema {
  id: string;
  /** i18n key for the column label. */
  labelKey: string;
  type: FieldType;
  required: boolean;
  /** Optional helper hint (i18n key). */
  hintKey?: string;
  /**
   * System-managed bookkeeping (provenance, confidence, flags). Hidden from
   * entry forms and table columns, but stored with the row.
   */
  hidden?: boolean;
  /** Allowed values for `select` fields. */
  options?: FieldOption[];
  /**
   * This field holds a verbatim quotation. It is checked against the text of
   * its source PDF on save; the result is stored in `${id}_verification`
   * ("verified" | "not_found" | "unreadable" | "pending") and
   * `${id}_verification_note`.
   */
  quote?: QuoteFieldConfig;
}

export interface QuoteFieldConfig {
  /**
   * Where the quote comes from: the row's own (first) evidence item, an
   * evidence-slot field of the same row, or the shared record's prior USCIS
   * decision.
   */
  source: { kind: "row" } | { kind: "field"; fieldId: string } | { kind: "prior_decision" };
  /** Field holding the "a | b" phrases to emphasize. */
  emphasisField?: string;
}

export interface EvidenceRuleSchema {
  /** Each row must cite at least this many evidence items. */
  minPerRow: number;
  /** i18n key describing what the evidence PDF should show. */
  descriptionKey: string;
}

export interface TableSchema {
  key: string;
  /** i18n key for the table caption, e.g. "Summary of manuscript reviews". */
  captionKey: string;
  fields: TableFieldSchema[];
  evidenceRule: EvidenceRuleSchema;
  /** Minimum number of rows required for the criterion to be complete. */
  minRows: number;
  /**
   * Kept and used by Elpis (drafting, later steps) but never shown to the
   * user as a table to fill: no editor, no completion requirement.
   */
  internal?: boolean;
}

/** A single free-form input collected outside of a repeating table. */
export interface InputFieldSchema {
  id: string;
  labelKey: string;
  type: FieldType;
  required: boolean;
  hintKey?: string;
  /** Evidence items that should back this input, if any. */
  evidenceDescriptionKey?: string;
  requiresEvidence?: boolean;
  /** Allowed values for `select` inputs. */
  options?: FieldOption[];
  /**
   * For `evidence` inputs: the tag stored on the uploaded evidence item
   * (criterion:input convention), e.g. "records:employment_letter".
   */
  evidenceTag?: string;
}

export type ResearchTaskKind =
  | "journal_originality"
  | "journal_significance"
  | "conference_originality"
  | "conference_significance";

export interface ResearchTaskSchema {
  kind: ResearchTaskKind;
  /** Table whose rows supply the entities (e.g. journals) to research. */
  sourceTableKey: string;
  /** When set, rows are loaded from this criterion instead of the current one. */
  sourceCriterionKey?: string;
  /** Field id within the source table holding the entity name. */
  entityFieldId: string;
  labelKey: string;
}

/**
 * The USCIS regulatory basis (or "final merits" / "supporting" for narrative
 * arguments that are not standalone regulatory criteria).
 */
export type RegulatoryBasis =
  | { kind: "regulatory"; citation: string }
  | { kind: "final_merits" }
  | { kind: "supporting" };

export interface CriterionDefinition {
  key: string;
  /** Sort order in the assembled petition and the sidebar. */
  order: number;
  titleKey: string;
  summaryKey: string;
  basis: RegulatoryBasis;
  /**
   * "template" criteria have full drafting logic derived from the reference
   * petition. "extensible" criteria are registered schemas without a finished
   * template yet; the UI labels them as available for future authoring.
   */
  maturity: "template" | "extensible";
  tables: TableSchema[];
  /**
   * Tables whose rows live on another criterion (usually Records / authorship)
   * but still count toward this agent's remaining items.
   */
  sharedTables?: { sourceCriterionKey: string; table: TableSchema }[];
  inputs: InputFieldSchema[];
  researchTasks: ResearchTaskSchema[];
  /**
   * Static caution notes shown to the user for this criterion (i18n keys),
   * e.g. warning that publication acceptance alone does not prove significance.
   */
  cautionKeys: string[];
  /**
   * "records" = the shared, general-purpose record (profile, documents,
   * journal/institution profiles, quotes). It owns tables but is never a
   * petition section. Defaults to "section".
   */
  role?: "section" | "records";
  /** Formal heading used in the assembled petition (always English). */
  petitionTitle?: string;
  /**
   * Petition "Part" the section belongs to: 1 = regulatory criteria
   * ("Part 1 Analysis"), 2 = final merits ("Part 2 Analysis").
   */
  part?: 1 | 2;
  /**
   * Criteria sharing a group render as one numbered section (e.g. original
   * contributions IV.A + major significance IV.B). The value is a key into
   * SECTION_GROUPS.
   */
  group?: string;
  /** Heading of this criterion inside its group (e.g. "Original scientific contributions"). */
  groupSubtitle?: string;
  /**
   * Which claim switches this section on. Defaults to the criterion key;
   * grouped criteria share their group's claim.
   */
  claimKey?: string;
  /** Always part of the petition (continued work, prospective benefit). */
  alwaysIncluded?: boolean;
  /** Bullet used in the cover letter and the conclusion. */
  coverBullet?: string;
}
