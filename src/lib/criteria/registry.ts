import type { CriterionDefinition, InputFieldSchema } from "./schema";
import {
  COLLABORATIONS_TABLE,
  CITING_WORKS_TABLE,
  EDITORIAL_BOARDS_TABLE,
  PEERS_TABLE,
  MEDIA_SUMMARIES_TABLE,
  FIGURES_TABLE,
  NOBEL_PAPERS_TABLE,
  PUBLICATION_METRICS_TABLE,
  SELECTIVE_RECOGNITIONS_TABLE,
  MEDIA_COVERAGE_TABLE,
  PRIOR_FINDINGS_TABLE,
  PRIOR_PETITIONS_TABLE,
  RECOMMENDATION_LETTERS_TABLE,
  INSTITUTIONS_TABLE,
  EMPLOYMENT_HISTORY_TABLE,
  JOURNAL_PROFILES_TABLE,
  JOURNAL_RANKINGS_TABLE,
  PRESENTATIONS_TABLE,
  PUBLISHER_PROFILES_TABLE,
  PUBLICATION_AUTHORS_TABLE,
  PUBLICATION_GRANTS_TABLE,
  PUBLICATIONS_TABLE,
  QUOTES_TABLE,
  REVIEWS_TABLE,
} from "./tables";

/**
 * Criterion keys are stable identifiers used across storage, drafting, and the
 * exhibit engine. Do not rename an existing key; add a new one instead.
 */
export const CRITERION_KEYS = {
  records: "records",
  continuedWork: "continued_work",
  judging: "judging",
  originalContributions: "original_contributions",
  majorSignificance: "major_significance",
  authorship: "authorship",
  sustainedAcclaim: "sustained_acclaim",
  topOfField: "top_of_field",
  prospectiveBenefit: "prospective_benefit",
} as const;

export type CriterionKey =
  (typeof CRITERION_KEYS)[keyof typeof CRITERION_KEYS];

/**
 * Ordered to support first-run intake (records / authorship) while keeping
 * the remaining sections aligned with a typical EB-1A research petition.
 */
/** Profile & key documents, collected first in the onboarding wizard. */
export const PROFILE_INPUTS: InputFieldSchema[] = [
  { id: "full_name", labelKey: "fields.full_name", type: "text", required: true, hintKey: "hints.full_name" },
  { id: "address_line1", labelKey: "fields.address_line1", type: "text", required: true },
  { id: "address_line2", labelKey: "fields.address_line2", type: "text", required: true, hintKey: "hints.address_line2" },
  { id: "phone", labelKey: "fields.phone", type: "text", required: false },
  { id: "email", labelKey: "fields.email", type: "email", required: false },
  { id: "field_of_expertise", labelKey: "fields.field_of_expertise", type: "text", required: true, hintKey: "hints.field_of_expertise" },
  { id: "employer", labelKey: "fields.employer", type: "text", required: true, hintKey: "hints.employer" },
  { id: "job_title", labelKey: "fields.job_title", type: "text", required: true },
  { id: "employment_letter_title", labelKey: "fields.employment_letter_title", type: "text", required: true, hintKey: "hints.employment_letter_title" },
  { id: "employment_letter", labelKey: "fields.employment_letter", type: "evidence", required: true, evidenceTag: "records:employment_letter", evidenceDescriptionKey: "evidence.employment_letter" },
  { id: "degree", labelKey: "fields.degree", type: "text", required: true, hintKey: "hints.degree" },
  { id: "degree_field", labelKey: "fields.degree_field", type: "text", required: true, hintKey: "hints.degree_field" },
  { id: "degree_university", labelKey: "fields.degree_university", type: "text", required: true },
  { id: "degree_country", labelKey: "fields.degree_country", type: "text", required: true },
  { id: "degree_certificate", labelKey: "fields.degree_certificate", type: "evidence", required: true, evidenceTag: "records:degree_certificate", evidenceDescriptionKey: "evidence.degree_certificate" },
  { id: "cv", labelKey: "fields.cv", type: "evidence", required: true, evidenceTag: "records:cv", evidenceDescriptionKey: "evidence.cv" },
  { id: "prior_decision", labelKey: "fields.prior_decision", type: "evidence", required: false, evidenceTag: "records:prior_decision", hintKey: "hints.prior_decision" },
  { id: "prior_officer_id", labelKey: "fields.prior_officer_id", type: "text", required: false, hintKey: "hints.prior_officer_id" },
  { id: "uscis_logo", labelKey: "fields.uscis_logo", type: "image", required: false, hintKey: "hints.uscis_logo" },
  { id: "letter_date", labelKey: "fields.letter_date", type: "date", required: true },
  { id: "uscis_address", labelKey: "fields.uscis_address", type: "textarea", required: true, hintKey: "hints.uscis_address" },
];

/**
 * Criteria sharing a `group` render as one numbered section of the petition
 * (e.g. IV = original contributions (IV.A) + major significance (IV.B)).
 */
export const SECTION_GROUPS: Record<
  string,
  { petitionTitle: string; citation: string; intro: string; coverBullet: string; claimKey: string }
> = {
  original_contributions: {
    petitionTitle:
      "Evidence of my original scientific contributions of major significance to the field",
    citation: "8 C.F.R. § 204.5(h)(3)(v)",
    intro:
      "The plain language of this criterion requires evidence that my contribution is (A) original, (B) of major significance to a scientific field.",
    coverBullet:
      "Evidence of my original scientific contributions of major significance to the field [8 C.F.R. § 204.5(h)(3)(v)]",
    claimKey: "original_contributions",
  },
};

/** Claimable sections, in petition order, with their default state. */
export const CLAIMS: { key: string; defaultClaimed: boolean; kind: "regulatory" | "final_merits" }[] = [
  { key: "judging", defaultClaimed: true, kind: "regulatory" },
  { key: "authorship", defaultClaimed: true, kind: "regulatory" },
  { key: "original_contributions", defaultClaimed: true, kind: "regulatory" },
  { key: "sustained_acclaim", defaultClaimed: true, kind: "final_merits" },
  { key: "top_of_field", defaultClaimed: true, kind: "final_merits" },
];

export const CRITERIA: CriterionDefinition[] = [
  {
    key: CRITERION_KEYS.records,
    role: "records",
    order: 0,
    titleKey: "criteria.records.title",
    summaryKey: "criteria.records.summary",
    basis: { kind: "supporting" },
    maturity: "template",
    tables: [
      RECOMMENDATION_LETTERS_TABLE,
      PRIOR_PETITIONS_TABLE,
      JOURNAL_PROFILES_TABLE,
      PUBLISHER_PROFILES_TABLE,
      INSTITUTIONS_TABLE,
      EMPLOYMENT_HISTORY_TABLE,
      QUOTES_TABLE,
      PRIOR_FINDINGS_TABLE,
      MEDIA_COVERAGE_TABLE,
      MEDIA_SUMMARIES_TABLE,
      FIGURES_TABLE,
    ],
    inputs: PROFILE_INPUTS,
    researchTasks: [],
    cautionKeys: [],
  },
  {
    key: CRITERION_KEYS.authorship,
    part: 1,
    petitionTitle:
      "Evidence of my authorship of scholarly articles in the field, in professional or major trade publications or other major media",
    coverBullet:
      "Evidence of my authorship of scholarly articles in the field, in professional publications [8 C.F.R. § 204.5(h)(3)(vi)]",
    order: 30,
    titleKey: "criteria.authorship.title",
    summaryKey: "criteria.authorship.summary",
    basis: { kind: "regulatory", citation: "8 C.F.R. § 204.5(h)(3)(vi)" },
    maturity: "template",
    tables: [
      PUBLICATIONS_TABLE,
      PRESENTATIONS_TABLE,
      // Derived from the publications table by the publication pipeline.
      PUBLICATION_AUTHORS_TABLE,
      PUBLICATION_GRANTS_TABLE,
      JOURNAL_RANKINGS_TABLE,
      PUBLICATION_METRICS_TABLE,
    ],
    inputs: [
      {
        id: "discipline_area",
        labelKey: "fields.discipline_area",
        type: "text",
        required: false,
        hintKey: "hints.discipline_area",
      },
    ],
    sharedTables: [
      { sourceCriterionKey: CRITERION_KEYS.records, table: PRIOR_FINDINGS_TABLE },
    ],
    researchTasks: [],
    cautionKeys: ["caution.authorship.presentation_mismatch"],
  },
  {
    key: CRITERION_KEYS.continuedWork,
    alwaysIncluded: true,
    petitionTitle:
      "Documentation to establish that I will continue to work in my claimed area of expertise",
    order: 10,
    titleKey: "criteria.continued_work.title",
    summaryKey: "criteria.continued_work.summary",
    basis: { kind: "supporting" },
    maturity: "template",
    // Both internal: legacy collaborations and the PubMed co-author
    // affiliations the letter uses. Nothing here is typed by the user.
    tables: [COLLABORATIONS_TABLE],
    sharedTables: [
      {
        sourceCriterionKey: CRITERION_KEYS.authorship,
        table: PUBLICATION_AUTHORS_TABLE,
      },
    ],
    inputs: [],
    researchTasks: [],
    cautionKeys: ["caution.continued_work.intent"],
  },
  {
    key: CRITERION_KEYS.judging,
    part: 1,
    petitionTitle:
      "Evidence of my participation, either individually or on a panel, as a judge of the work of others in the same or an allied field of specialization for which classification is sought",
    coverBullet:
      "Evidence of my participation, either individually or on a panel, as a judge of the work of others in the same or an allied field of specialization for which classification is sought [8 C.F.R. § 204.5(h)(3)(iv)]",
    order: 20,
    titleKey: "criteria.judging.title",
    summaryKey: "criteria.judging.summary",
    basis: { kind: "regulatory", citation: "8 C.F.R. § 204.5(h)(3)(iv)" },
    maturity: "template",
    tables: [{ ...REVIEWS_TABLE, minRows: 1 }, EDITORIAL_BOARDS_TABLE],
    sharedTables: [
      { sourceCriterionKey: CRITERION_KEYS.records, table: PRIOR_FINDINGS_TABLE },
    ],
    inputs: [],
    researchTasks: [],
    cautionKeys: ["caution.judging.independent"],
  },
  {
    key: CRITERION_KEYS.originalContributions,
    part: 1,
    group: "original_contributions",
    groupSubtitle: "Original scientific contributions",
    claimKey: "original_contributions",
    order: 40,
    titleKey: "criteria.original_contributions.title",
    summaryKey: "criteria.original_contributions.summary",
    basis: { kind: "regulatory", citation: "8 C.F.R. § 204.5(h)(3)(v)" },
    maturity: "template",
    tables: [],
    sharedTables: [
      {
        sourceCriterionKey: CRITERION_KEYS.authorship,
        table: { ...PUBLICATIONS_TABLE, minRows: 1 },
      },
      { sourceCriterionKey: CRITERION_KEYS.records, table: MEDIA_COVERAGE_TABLE },
      { sourceCriterionKey: CRITERION_KEYS.records, table: PRIOR_FINDINGS_TABLE },
    ],
    inputs: [],
    // Journal originality quotes now come from the quotation registry.
    researchTasks: [],
    cautionKeys: [
      "caution.original_contributions.acceptance",
      "caution.original_contributions.role",
    ],
  },
  {
    key: CRITERION_KEYS.majorSignificance,
    part: 1,
    group: "original_contributions",
    groupSubtitle: "Major significance of my contributions",
    claimKey: "original_contributions",
    order: 45,
    titleKey: "criteria.major_significance.title",
    summaryKey: "criteria.major_significance.summary",
    basis: { kind: "regulatory", citation: "8 C.F.R. § 204.5(h)(3)(v)" },
    maturity: "template",
    tables: [
      CITING_WORKS_TABLE,
      SELECTIVE_RECOGNITIONS_TABLE,
      NOBEL_PAPERS_TABLE,
    ],
    sharedTables: [
      {
        sourceCriterionKey: CRITERION_KEYS.authorship,
        table: { ...PUBLICATIONS_TABLE, minRows: 1 },
      },
      { sourceCriterionKey: CRITERION_KEYS.records, table: MEDIA_COVERAGE_TABLE },
      { sourceCriterionKey: CRITERION_KEYS.records, table: MEDIA_SUMMARIES_TABLE },
      { sourceCriterionKey: CRITERION_KEYS.authorship, table: PUBLICATION_METRICS_TABLE },
    ],
    // Citation history, RCR and Semantic Scholar are filled by Elpis (OpenAlex,
    // iCite, Semantic Scholar) and kept as data: nothing for the user to type.
    // The Nobel comparison is found by Elpis too (nobel job): its year, field,
    // papers and evidence are stored as data, not typed.
    inputs: [],
    // Journal significance quotes now come from the quotation registry.
    researchTasks: [],
    cautionKeys: [
      "caution.major_significance.impact",
      "caution.original_contributions.role",
    ],
  },
  {
    key: CRITERION_KEYS.sustainedAcclaim,
    part: 2,
    petitionTitle: "Sustained international acclaim",
    coverBullet:
      "I enjoy sustained national and international acclaim and my achievements have been recognized in the described field of expertise.",
    order: 120,
    titleKey: "criteria.sustained_acclaim.title",
    summaryKey: "criteria.sustained_acclaim.summary",
    basis: { kind: "final_merits" },
    maturity: "template",
    tables: [],
    sharedTables: [
      { sourceCriterionKey: CRITERION_KEYS.authorship, table: PUBLICATIONS_TABLE },
      { sourceCriterionKey: CRITERION_KEYS.judging, table: REVIEWS_TABLE },
    ],
    inputs: [],
    researchTasks: [],
    cautionKeys: ["caution.sustained_acclaim.sustained"],
  },
  {
    key: CRITERION_KEYS.topOfField,
    part: 2,
    petitionTitle:
      "I am one of a small percentage who have risen to the very top of the field of endeavor",
    coverBullet:
      "I achieved significant level of expertise in my scientific field demonstrating that I am one of a small percentage who have risen to the very top of the field of endeavor.",
    order: 130,
    titleKey: "criteria.top_of_field.title",
    summaryKey: "criteria.top_of_field.summary",
    basis: { kind: "final_merits" },
    maturity: "template",
    tables: [PEERS_TABLE],
    sharedTables: [
      { sourceCriterionKey: CRITERION_KEYS.records, table: EMPLOYMENT_HISTORY_TABLE },
      { sourceCriterionKey: CRITERION_KEYS.records, table: INSTITUTIONS_TABLE },
      { sourceCriterionKey: CRITERION_KEYS.records, table: JOURNAL_PROFILES_TABLE },
      { sourceCriterionKey: CRITERION_KEYS.authorship, table: JOURNAL_RANKINGS_TABLE },
      { sourceCriterionKey: CRITERION_KEYS.authorship, table: PUBLICATION_METRICS_TABLE },
      { sourceCriterionKey: CRITERION_KEYS.authorship, table: PUBLICATIONS_TABLE },
      { sourceCriterionKey: CRITERION_KEYS.judging, table: REVIEWS_TABLE },
    ],
    // The comparison figures, percentiles and their printouts are written by
    // the peers and citations jobs (results only).
    inputs: [],
    researchTasks: [],
    cautionKeys: ["caution.top_of_field.comparison_group"],
  },
  {
    key: CRITERION_KEYS.prospectiveBenefit,
    alwaysIncluded: true,
    petitionTitle:
      "My entry to the United States will substantially benefit prospectively the United States",
    order: 140,
    titleKey: "criteria.prospective_benefit.title",
    summaryKey: "criteria.prospective_benefit.summary",
    basis: { kind: "supporting" },
    maturity: "template",
    tables: [],
    inputs: [
      {
        id: "benefit_statement",
        labelKey: "fields.benefit_statement",
        type: "textarea",
        required: false,
        hintKey: "hints.benefit_statement",
      },
      { id: "benefit_evidence", labelKey: "fields.benefit_evidence", type: "evidence", required: false, evidenceTag: "prospective_benefit:benefit_evidence" },
      { id: "niw_approval", labelKey: "fields.niw_approval", type: "evidence", required: false, evidenceTag: "prospective_benefit:niw_approval", hintKey: "hints.niw_approval" },
    ],
    researchTasks: [],
    cautionKeys: ["caution.prospective_benefit.speculative"],
  },
];

const CRITERIA_BY_KEY = new Map(CRITERIA.map((c) => [c.key, c]));

export function getCriterion(key: string): CriterionDefinition | undefined {
  return CRITERIA_BY_KEY.get(key);
}

/** Petition sections (the shared record is excluded), in petition order. */
export function listCriteria(): CriterionDefinition[] {
  return CRITERIA.filter((criterion) => criterion.role !== "records").sort(
    (a, b) => a.order - b.order,
  );
}

/** The claim switch that controls a criterion. */
export function claimKeyOf(criterion: CriterionDefinition): string {
  return criterion.claimKey ?? criterion.key;
}

export function getTableSchema(criterionKey: string, tableKey: string) {
  const criterion = getCriterion(criterionKey);
  const owned = criterion?.tables.find((table) => table.key === tableKey);

  if (owned) {
    return owned;
  }

  const shared = criterion?.sharedTables?.find(
    (entry) => entry.table.key === tableKey,
  );

  if (shared) {
    return shared.table;
  }

  for (const candidate of CRITERIA) {
    const table = candidate.tables.find((entry) => entry.key === tableKey);

    if (table) {
      return table;
    }
  }

  return undefined;
}

export function tableOwnerKey(
  criterionKey: string,
  tableKey: string,
): string {
  const criterion = getCriterion(criterionKey);
  const shared = criterion?.sharedTables?.find(
    (entry) => entry.table.key === tableKey,
  );

  if (shared) {
    return shared.sourceCriterionKey;
  }

  return criterionKey;
}
