/**
 * Per-checklist-item agent jobs. Nested items are petition table-of-contents
 * subsections only — never a second copy of the parent agent title.
 */

export type TaskRunStatus =
  | "idle"
  | "processing"
  | "pass"
  | "needs_review"
  | "fail";

export type TaskKind =
  | "compile_table"
  | "journal_originality"
  | "journal_significance"
  | "journal_ranking"
  | "narrative";

export interface AgentTaskDefinition {
  id: string;
  criterionKey: string;
  titleKey: string;
  instructionKey: string;
  kind: TaskKind;
  sources: { criterionKey: string; tableKey: string }[];
  /** Optional free-form inputs this task edits. */
  inputIds?: string[];
  entityFieldId?: string;
  /** When false, the task still runs with the section but is not listed in nav. */
  showInNav?: boolean;
}

export function taskDraftKey(criterionKey: string, taskId: string): string {
  return `task:${criterionKey}:${taskId}`;
}

export function parseTaskDraftKey(
  key: string,
): { criterionKey: string; taskId: string } | null {
  if (!key.startsWith("task:")) {
    return null;
  }

  const parts = key.split(":");

  if (parts.length < 3) {
    return null;
  }

  return { criterionKey: parts[1]!, taskId: parts.slice(2).join(":") };
}

function task(
  definition: AgentTaskDefinition,
): AgentTaskDefinition {
  return { showInNav: true, ...definition };
}

export const AGENT_TASKS: AgentTaskDefinition[] = [
  // Continuing work in the field: one page, written from the documents
  // (employment letter, CV, PubMed co-authors). Nothing to type.
  task({
    id: "continued_work_section",
    criterionKey: "continued_work",
    titleKey: "tasks.continued_work_section.title",
    instructionKey: "tasks.continued_work_section.instructions",
    kind: "narrative",
    sources: [],
    inputIds: [],
  }),
  // Judging the work of others: one page (manuscript reviews, editorial
  // boards, and what a previous USCIS decision said), no separate parts.
  task({
    id: "judging_section",
    criterionKey: "judging",
    titleKey: "tasks.judging_section.title",
    instructionKey: "tasks.judging_section.instructions",
    kind: "compile_table",
    sources: [
      { criterionKey: "judging", tableKey: "manuscript_reviews" },
      { criterionKey: "judging", tableKey: "editorial_boards" },
      { criterionKey: "records", tableKey: "prior_findings" },
    ],
  }),
  task({
    id: "publications_table",
    criterionKey: "authorship",
    titleKey: "tasks.publications_table.title",
    instructionKey: "tasks.publications_table.instructions",
    kind: "compile_table",
    sources: [{ criterionKey: "authorship", tableKey: "publications" }],
  }),
  task({
    id: "presentations_table",
    criterionKey: "authorship",
    titleKey: "tasks.presentations_table.title",
    instructionKey: "tasks.presentations_table.instructions",
    kind: "compile_table",
    sources: [{ criterionKey: "authorship", tableKey: "presentations" }],
  }),
  task({
    id: "authorship_uscis_prior",
    criterionKey: "authorship",
    titleKey: "tasks.authorship_uscis_prior.title",
    instructionKey: "tasks.authorship_uscis_prior.instructions",
    kind: "compile_table",
    sources: [{ criterionKey: "records", tableKey: "prior_findings" }],
  }),
  task({
    id: "media_novelty",
    criterionKey: "original_contributions",
    titleKey: "tasks.media_novelty.title",
    instructionKey: "tasks.media_novelty.instructions",
    kind: "compile_table",
    sources: [{ criterionKey: "records", tableKey: "media_coverage" }],
  }),
  task({
    id: "journals_original",
    criterionKey: "original_contributions",
    titleKey: "tasks.journals_original.title",
    instructionKey: "tasks.journals_original.instructions",
    kind: "journal_originality",
    // No publications table here: Elpis finds each journal's About page and
    // its "original research only" sentence (the reference has no table).
    sources: [],
    entityFieldId: "journal",
  }),
  task({
    id: "original_uscis",
    criterionKey: "original_contributions",
    titleKey: "tasks.original_uscis.title",
    instructionKey: "tasks.original_uscis.instructions",
    kind: "compile_table",
    sources: [{ criterionKey: "records", tableKey: "prior_findings" }],
  }),
  task({
    id: "funding_agencies",
    criterionKey: "original_contributions",
    titleKey: "tasks.funding_agencies.title",
    instructionKey: "tasks.funding_agencies.instructions",
    kind: "compile_table",
    sources: [{ criterionKey: "authorship", tableKey: "publication_grants" }],
  }),
  task({
    id: "media_commentary",
    criterionKey: "major_significance",
    titleKey: "tasks.media_commentary.title",
    instructionKey: "tasks.media_commentary.instructions",
    kind: "compile_table",
    sources: [{ criterionKey: "records", tableKey: "media_coverage" }, { criterionKey: "records", tableKey: "media_summaries" }],
  }),
  task({
    id: "citation_history",
    criterionKey: "major_significance",
    titleKey: "tasks.citation_history.title",
    instructionKey: "tasks.citation_history.instructions",
    kind: "compile_table",
    sources: [],
    // Filled by Elpis from OpenAlex (results only).
    inputIds: [],
  }),
  task({
    id: "third_party_use",
    criterionKey: "major_significance",
    titleKey: "tasks.third_party_use.title",
    instructionKey: "tasks.third_party_use.instructions",
    kind: "compile_table",
    sources: [{ criterionKey: "major_significance", tableKey: "citing_works" }],
  }),
  task({
    id: "expert_letters",
    criterionKey: "major_significance",
    titleKey: "tasks.expert_letters.title",
    instructionKey: "tasks.expert_letters.instructions",
    kind: "compile_table",
    // Built from the signed recommendation letters (letters job picks each
    // writer's own words, checked against the letter).
    sources: [{ criterionKey: "records", tableKey: "recommendation_letters" }],
    inputIds: [],
  }),
  task({
    id: "journals_significance",
    criterionKey: "major_significance",
    titleKey: "tasks.journals_significance.title",
    instructionKey: "tasks.journals_significance.instructions",
    kind: "journal_significance",
    // No publications table: Elpis quotes each journal's About page (like originality).
    sources: [],
    entityFieldId: "journal",
  }),
  task({
    id: "reviewer_selection",
    criterionKey: "major_significance",
    titleKey: "tasks.reviewer_selection.title",
    instructionKey: "tasks.reviewer_selection.instructions",
    kind: "compile_table",
    // The journals the petitioner REVIEWED for (not published in): shown by
    // the reviewed-journals panel (criteria, rejection rate, evidence).
    sources: [{ criterionKey: "records", tableKey: "journal_profiles" }],
    inputIds: [],
  }),
  task({
    id: "selective_recognition",
    criterionKey: "major_significance",
    titleKey: "tasks.selective_recognition.title",
    instructionKey: "tasks.selective_recognition.instructions",
    kind: "compile_table",
    sources: [{ criterionKey: "major_significance", tableKey: "selective_recognitions" }],
  }),
  task({
    id: "rcr",
    criterionKey: "major_significance",
    titleKey: "tasks.rcr.title",
    instructionKey: "tasks.rcr.instructions",
    kind: "compile_table",
    // Results only: computed from the publications (iCite) on Run.
    sources: [],
    inputIds: [],
  }),
  task({
    id: "semantic_scholar",
    criterionKey: "major_significance",
    titleKey: "tasks.semantic_scholar.title",
    instructionKey: "tasks.semantic_scholar.instructions",
    kind: "compile_table",
    // Results only: computed from the publications (Semantic Scholar) on Run.
    sources: [],
    inputIds: [],
  }),
  task({
    id: "fcr",
    criterionKey: "major_significance",
    titleKey: "tasks.fcr.title",
    instructionKey: "tasks.fcr.instructions",
    kind: "compile_table",
    sources: [{ criterionKey: "authorship", tableKey: "publication_metrics" }],
  }),
  task({
    id: "nobel_comparison",
    criterionKey: "major_significance",
    titleKey: "tasks.nobel_comparison.title",
    instructionKey: "tasks.nobel_comparison.instructions",
    kind: "compile_table",
    // Results only: Elpis chooses the papers and files the evidence (nobel job).
    sources: [{ criterionKey: "major_significance", tableKey: "nobel_papers" }],
    inputIds: [],
  }),
  task({
    id: "sustained_publications",
    criterionKey: "sustained_acclaim",
    titleKey: "tasks.sustained_publications.title",
    instructionKey: "tasks.sustained_publications.instructions",
    kind: "compile_table",
    sources: [],
    inputIds: [],
  }),
  task({
    id: "sustained_reviews",
    criterionKey: "sustained_acclaim",
    titleKey: "tasks.sustained_reviews.title",
    instructionKey: "tasks.sustained_reviews.instructions",
    kind: "compile_table",
    // Results only: built from the manuscript reviews; quotations by the reviewers job.
    sources: [],
  }),
  task({
    id: "leading_institutions",
    criterionKey: "top_of_field",
    titleKey: "tasks.leading_institutions.title",
    instructionKey: "tasks.leading_institutions.instructions",
    kind: "compile_table",
    // Your positions (from the CV, editable) and the institutions' standing (institutions job).
    sources: [
      { criterionKey: "records", tableKey: "employment_history" },
      { criterionKey: "records", tableKey: "institutions" },
    ],
  }),
  task({
    id: "selective_journals",
    criterionKey: "top_of_field",
    titleKey: "tasks.selective_journals.title",
    instructionKey: "tasks.selective_journals.instructions",
    kind: "compile_table",
    sources: [{ criterionKey: "records", tableKey: "journal_profiles" }],
  }),
  task({
    id: "ranking_journals",
    criterionKey: "top_of_field",
    titleKey: "tasks.ranking_journals.title",
    instructionKey: "tasks.journal_rankings_scimago.instructions",
    kind: "journal_ranking",
    sources: [{ criterionKey: "authorship", tableKey: "journal_rankings" }],
    inputIds: ["journal_rankings"],
  }),
  task({
    id: "beamplot",
    criterionKey: "top_of_field",
    titleKey: "tasks.beamplot.title",
    instructionKey: "tasks.beamplot.instructions",
    kind: "compile_table",
    // Results only: OpenAlex citation percentiles (citations job).
    sources: [{ criterionKey: "authorship", tableKey: "publication_metrics" }],
    inputIds: [],
  }),
  task({
    id: "top_journal_reviews",
    criterionKey: "top_of_field",
    titleKey: "tasks.top_journal_reviews.title",
    instructionKey: "tasks.top_journal_reviews.instructions",
    kind: "journal_ranking",
    sources: [{ criterionKey: "authorship", tableKey: "journal_rankings" }],
    inputIds: ["journal_rankings"],
  }),
  task({
    id: "peer_comparison",
    criterionKey: "top_of_field",
    titleKey: "tasks.peer_comparison.title",
    instructionKey: "tasks.peer_comparison.instructions",
    kind: "compile_table",
    // Results only: the peers job compares and the institutions job documents their universities.
    sources: [{ criterionKey: "top_of_field", tableKey: "peers" }, { criterionKey: "records", tableKey: "institutions" }],
    inputIds: [],
  }),
  task({
    id: "benefit_narrative",
    criterionKey: "prospective_benefit",
    titleKey: "tasks.benefit_narrative.title",
    instructionKey: "tasks.benefit_narrative.instructions",
    kind: "narrative",
    sources: [],
    inputIds: ["benefit_statement", "benefit_evidence", "niw_approval"],
  }),
];

export function listTasksFor(criterionKey: string): AgentTaskDefinition[] {
  return AGENT_TASKS.filter((entry) => entry.criterionKey === criterionKey);
}

/**
 * Sub-parts shown under an agent. Only a section made of genuinely different
 * parts has them: a section with a single part opens straight to it, with no
 * sub-part repeating the section itself.
 */
export function listNavTasksFor(criterionKey: string): AgentTaskDefinition[] {
  const tasks = listTasksFor(criterionKey).filter((entry) => entry.showInNav !== false);

  return tasks.length > 1 ? tasks : [];
}

export function getTask(
  criterionKey: string,
  taskId: string,
): AgentTaskDefinition | undefined {
  return AGENT_TASKS.find(
    (entry) => entry.criterionKey === criterionKey && entry.id === taskId,
  );
}
