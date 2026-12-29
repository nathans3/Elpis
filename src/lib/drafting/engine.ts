import type {
  DraftBlock,
  DraftWarning,
  EvidenceRow,
  SectionDraft,
  TextRun,
} from "@/lib/types";
import { getCriterion, getTableSchema } from "@/lib/criteria/registry";
import { checkDraftGrounding } from "@/lib/validation/grounding";
import { CRITERION_KEYS } from "@/lib/criteria/registry";
import type { AgentTaskDefinition } from "@/lib/agents/catalog";
import {
  DraftInput,
  GENERATOR_VERSION,
} from "./context";
import { exhibit, quoteRuns, t } from "./runs";
import { collectRecordTitles, collectRegisteredQuotes } from "@/lib/quotes/fields";
import { uploadedFigureBlocks, uploadedFigureIds } from "./templates/figures";
import {
  acceptanceRateBlocks,
  beamplotBlocks,
  leadingInstitutionBlocks,
  peerComparisonBlocks,
  prospectiveBenefitBlocks,
  publishedRankingBlocks,
  reviewedRankingBlocks,
  sustainedAcclaimBlocks,
  sustainedPublicationBlocks,
  sustainedReviewBlocks,
  topOfFieldBlocks,
} from "./templates/part2";
import {
  citationHistoryBlocks,
  citedByOthersBlocks,
  expertLetterBlocks,
  fcrBlocks,
  influentialCitationBlocks,
  journalSignificanceBlocks,
  majorSignificanceBlocks,
  mediaCommentaryBlocks,
  nobelComparisonBlocks,
  rcrBlocks,
  reviewerCriteriaBlocks,
  selectiveRecognitionBlocks,
} from "./templates/significance";
import {
  authoredArticleBlocks,
  authorshipBlocks,
  editorialBoardBlocks,
  journalOriginalityBlocks,
  conferenceOriginalityBlocks,
  judgingBlocks,
  mediaNoveltyBlocks,
  presentationBlocks,
  priorFindingBlocks,
  reviewBlocks,
  uscisAcknowledgmentBlocks,
} from "./templates/part1";
import {
  NEEDS_INPUT_TEXT,
  collaborationBlocks,
  collaborationRuns,
  fundingBlocks,
  pipelineWarnings,
  publicationBlocks,
  type PipelineTable,
} from "./publications";

/**
 * Deterministic, grounded drafting engine. Each builder mirrors the reference
 * petition's rhetorical pattern where the evidence supports it:
 *   statement of fact -> verbatim cited support -> restrained conclusion.
 *
 * No builder invents facts. Every claim is derived from a structured input,
 * a table row, or an approved research quote, and every citation is a semantic
 * exhibit reference resolved later by the exhibit engine.
 */

/** Merge template warnings (deduplicated) after the grounding warnings. */
function withSink(sink: DraftWarning[], warnings: DraftWarning[]): DraftWarning[] {
  const seen = new Set(warnings.map((warning) => warning.message));

  return [...warnings, ...sink.filter((warning) => !seen.has(warning.message) && seen.add(warning.message))];
}

/** Sections that end with "USCIS has previously concluded that I met the criterion…", and the citation used. */
const PRIOR_FINDING_SECTIONS: Record<string, string> = {
  [CRITERION_KEYS.originalContributions]: "8 CFR §204.5(h)(3)(v)",
  [CRITERION_KEYS.majorSignificance]: "8 CFR §204.5(h)(3)(v)",
  [CRITERION_KEYS.sustainedAcclaim]: "8 CFR §204.5(h)(3)",
  [CRITERION_KEYS.topOfField]: "8 CFR §204.5(h)(2)",
};

export function draftSection(input: DraftInput): SectionDraft {
  const builder = BUILDERS[input.criterionKey] ?? draftGeneric;
  const sink: DraftWarning[] = [];
  const built0 = builder({ ...input, warnings: sink });
  // A previous USCIS decision that found this criterion met is quoted at the
  // end of the section (judging and authorship place it themselves).
  const prior = PRIOR_FINDING_SECTIONS[input.criterionKey];
  const built = prior ? [...built0, ...priorFindingBlocks({ ...input, warnings: sink }, input.criterionKey, prior)] : built0;
  const placement = `section:${input.criterionKey}`;
  // Screenshots placed at the end of a section need the section to exist.
  const blocks = built.length > 0 ? [...built, ...uploadedFigureBlocks(input, placement)] : built;

  if (built.length === 0 && uploadedFigureIds(input, placement).length > 0) {
    sink.push({ level: "caution", message: "A figure is placed at the end of this section, which has no content yet, so it is not shown." });
  }

  const warnings = withSink(sink, [
    ...collectWarnings(input, blocks),
    ...pipelineWarnings(input, SECTION_PIPELINE_TABLES[input.criterionKey] ?? []),
  ]);
  const status = blocks.length === 0 ? "empty" : "ready";

  return {
    criterionKey: input.criterionKey,
    status,
    blocks,
    warnings,
    generatorVersion: GENERATOR_VERSION,
  };
}

/** Draft a single checklist-task job using the same grounded builders. */
export function draftTask(
  task: AgentTaskDefinition,
  input: DraftInput,
): SectionDraft {
  const sink: DraftWarning[] = [];
  const blocks = taskBlocks(task, { ...input, warnings: sink });
  const warnings = withSink(sink, [
    ...collectWarnings({ ...input, criterionKey: task.criterionKey }, blocks),
    ...pipelineWarnings(input, TASK_PIPELINE_TABLES[task.id] ?? []),
  ]);
  const status = blocks.length === 0 ? "empty" : "ready";

  return {
    criterionKey: `task:${task.criterionKey}:${task.id}`,
    status,
    blocks,
    warnings,
    generatorVersion: GENERATOR_VERSION,
  };
}

/** Pipeline tables whose blank cells each section / task must surface. */
const SECTION_PIPELINE_TABLES: Record<string, PipelineTable[]> = {
  [CRITERION_KEYS.continuedWork]: ["publication_authors"],
  [CRITERION_KEYS.originalContributions]: ["publication_grants", "policy_manual"],
  [CRITERION_KEYS.topOfField]: ["journal_rankings"],
};

const TASK_PIPELINE_TABLES: Record<string, PipelineTable[]> = {
  collaborator_affiliations: ["publication_authors"],
  funding_agencies: ["publication_grants", "policy_manual"],
  ranking_journals: ["journal_rankings"],
};

/** IV.B checklist tasks, each showing its own subsection. */
const SIGNIFICANCE_TASKS: Record<string, (input: DraftInput) => DraftBlock[]> = {
  media_commentary: mediaCommentaryBlocks,
  citation_history: citationHistoryBlocks,
  third_party_use: citedByOthersBlocks,
  expert_letters: expertLetterBlocks,
  reviewer_selection: reviewerCriteriaBlocks,
  selective_recognition: selectiveRecognitionBlocks,
  rcr: rcrBlocks,
  // Part 2 / VII
  sustained_publications: sustainedPublicationBlocks,
  sustained_reviews: sustainedReviewBlocks,
  leading_institutions: leadingInstitutionBlocks,
  selective_journals: acceptanceRateBlocks,
  ranking_journals: publishedRankingBlocks,
  beamplot: beamplotBlocks,
  top_journal_reviews: reviewedRankingBlocks,
  peer_comparison: peerComparisonBlocks,
  benefit_narrative: prospectiveBenefitBlocks,
  semantic_scholar: influentialCitationBlocks,
  fcr: fcrBlocks,
  nobel_comparison: nobelComparisonBlocks,
};

function taskBlocks(task: AgentTaskDefinition, input: DraftInput): DraftBlock[] {
  if (task.id in SIGNIFICANCE_TASKS) {
    return SIGNIFICANCE_TASKS[task.id]!(input);
  }

  switch (task.kind) {
    case "compile_table":
      if (task.id === "judging_section") {
        return judgingBlocks(input);
      }

      if (task.id === "judging_reviews" || task.id === "sustained_reviews" || task.id === "top_journal_reviews") {
        return reviewBlocks(input);
      }

      if (task.id === "judging_boards") {
        return editorialBoardBlocks(input);
      }

      if (task.id === "judging_uscis_prior") {
        return priorFindingBlocks(input, "judging", "8 CFR §204.5(h)(3)(iv)");
      }

      if (task.id === "authorship_uscis_prior") {
        return priorFindingBlocks(input, "authorship", "8 CFR §204.5(h)(3)(vi)");
      }

      if (task.id === "media_novelty") {
        return mediaNoveltyBlocks(input);
      }

      if (task.id === "original_uscis") {
        return uscisAcknowledgmentBlocks(input);
      }

      if (task.id === "publications_table") {
        return authoredArticleBlocks(input);
      }

      if (task.id in SIGNIFICANCE_TASKS) {
        return SIGNIFICANCE_TASKS[task.id]!(input);
      }

      if (task.id === "sustained_publications") {
        return publicationBlocks(input, {
          caption: "Sustained publications in international journals",
          heading: "Sustained publications in international journals",
          withJournals: false,
          tableId: "sustained_publications",
        });
      }

      if (task.id === "presentations_table") {
        return presentationBlocks(input);
      }

      if (task.id === "collaborator_affiliations") {
        return collaborationBlocks(input);
      }

      if (task.id === "funding_agencies") {
        return fundingBlocks(input, { workingTable: true });
      }

      return draftSourceTables(task, input);
    case "journal_originality":
      return originalityBlocks(input);
    case "journal_ranking":
      return [
        ...publishedRankingBlocks(input),
        ...draftNarrativeTask({ ...task, sources: [] }, input),
      ];
    case "journal_significance":
      if (task.id === "journals_significance") {
        return journalSignificanceBlocks(input);
      }

      return policyExamples(input, {
        criterionKey: task.criterionKey,
        entityKind: "journal",
        heading:
          task.id === "selective_journals"
            ? "I published my findings in very selective journals"
            : "The journals where I published my findings accept only significant research findings",
        conclusion:
          task.id === "selective_journals"
            ? "is highly selective, supporting that the petitioner is among a small percentage at the top of the field."
            : "is a journal of recognized standing, and publication there supports that the contribution is of major significance to the field.",
      });
    case "narrative":
      // Section I tasks show their part of the templated section.
      // Continuing work is one page that writes both of its sections.
      if (task.id === "continued_work_section") {
        return draftContinuedWork(input);
      }

      if (task.id === "employment_letter" || task.id === "personal_statement") {
        const section = draftContinuedWork(input);
        const split = section.findIndex(
          (block) => block.kind === "heading" && block.text === "Personal statement",
        );

        return task.id === "employment_letter" ? section.slice(0, split) : section.slice(split);
      }

      return draftNarrativeTask(task, input);
    default:
      return [];
  }
}

function draftNarrativeTask(
  task: AgentTaskDefinition,
  input: DraftInput,
): DraftBlock[] {
  const ids = task.inputIds ?? Object.keys(input.inputs);
  const blocks: DraftBlock[] = [];

  for (const id of ids) {
    const value = input.inputs[id]?.trim();

    if (!value) {
      continue;
    }

    blocks.push({ kind: "paragraph", runs: [t(value)] });
  }

  if (task.sources.length > 0) {
    blocks.push(...draftSourceTables(task, input));
  }

  return blocks;
}

function draftSourceTables(
  task: AgentTaskDefinition,
  input: DraftInput,
): DraftBlock[] {
  const blocks: DraftBlock[] = [];

  for (const source of task.sources) {
    const schema = getTableSchema(source.criterionKey, source.tableKey);
    const rows = input.rowsByTable[source.tableKey] ?? [];

    if (!schema || rows.length === 0) {
      continue;
    }

    blocks.push({
      kind: "table",
      table: {
        caption: source.tableKey.replace(/_/g, " "),
        headers: [
          "No",
          ...visibleFields(schema.fields).map((field) => field.id.replace(/_/g, " ")),
          "Evidence",
        ],
        rows: rows.map((row, index) => [
          [t(`${index + 1}`)],
          ...visibleFields(schema.fields).map((field) => [t(row.values[field.id] ?? "")]),
          [exhibit(row.evidenceItemIds)],
        ]),
      },
    });
  }

  return blocks;
}

type Builder = (input: DraftInput) => DraftBlock[];

/** Bookkeeping fields (provenance, confidence, JSON) never reach the petition. */
function visibleFields<T extends { hidden?: boolean }>(fields: T[]): T[] {
  return fields.filter((field) => !field.hidden);
}

function collectWarnings(input: DraftInput, blocks: DraftBlock[]): DraftWarning[] {
  const warnings: DraftWarning[] = [];
  const criterion = getCriterion(input.criterionKey);

  if (criterion?.maturity === "extensible") {
    warnings.push({
      level: "info",
      message:
        "This criterion uses a generalized template. Review the generated section carefully before filing.",
    });
  }

  warnings.push(
    ...checkDraftGrounding(blocks, {
      evidence: input.evidence,
      registeredQuotes: collectRegisteredQuotes(Object.values(input.rowsByTable).flat()),
      recordTitles: collectRecordTitles(Object.values(input.rowsByTable).flat()),
    }),
  );

  return warnings;
}

// --- Continued work / future intent -----------------------------------------

/**
 * Section I, written entirely from the documents: the employment letter (and
 * the employer and job title read from it or the CV) and the U.S.
 * collaborations found in PubMed co-author affiliations. Nothing is typed by
 * the user; a statement typed before this change is no longer printed.
 */
const draftContinuedWork: Builder = (input) => {
  const { profile } = input;
  const record = profile.record;
  const blocks: DraftBlock[] = [];
  const employer = record?.employer || profile.employer || "";
  const letterTitle = record?.employmentLetterTitle?.trim();
  const employmentEvidence = record?.employmentLetterId
    ? [record.employmentLetterId]
    : evidenceForInput(input, "employer");

  // (I.A) Employment Letter
  blocks.push({ kind: "heading", level: 3, text: "Employment Letter" });
  blocks.push({
    kind: "paragraph",
    runs: [
      t(
        `The ${letterTitle || "employment letter"} confirms my employment${record?.jobTitle?.trim() ? ` as ${record.jobTitle.trim()}` : ""} at ${employer || NEEDS_INPUT_TEXT}`,
      ),
      ...(employmentEvidence.length > 0
        ? [t(" ["), exhibit(employmentEvidence), t("]")]
        : [t(` ${NEEDS_INPUT_TEXT}`)]),
      t("."),
    ],
  });

  // (I.B) Personal statement
  const collaboration = collaborationRuns(input);
  blocks.push({ kind: "heading", level: 3, text: "Personal statement" });
  blocks.push({
    kind: "paragraph",
    runs: [
      t(
        `I am passionate about advancing the field of ${profile.field} through my research in the United States, and I affirm that I\u2019ll continue to work in my area of expertise.`,
      ),
      ...(employer && record?.jobTitle?.trim()
        ? [
            t(` In my current position as ${record.jobTitle.trim()} at ${employer}`),
            ...(employmentEvidence.length > 0 ? [t(" ["), exhibit(employmentEvidence), t("]")] : []),
            t(`, I continue my research in ${profile.field}.`),
          ]
        : []),
      // The closing affirmation only follows the collaboration evidence; on
      // its own it would repeat the opening sentence.
      ...(collaboration
        ? [t(" "), ...collaboration, t(" Therefore, I affirm that I\u2019ll continue to work in my claimed area of expertise.")]
        : []),
    ],
  });

  return blocks;
};

// --- Original contributions (novelty) ---------------------------------------

/** IV.A2: the journals, then the conferences, that accept only original work. */
function originalityBlocks(input: DraftInput) {
  const journals = journalOriginalityBlocks(input);

  return [...journals, ...conferenceOriginalityBlocks(input, journals.length > 0)];
}

/** IV.A: A1 media novelty, A2 journal and conference originality, A3 USCIS, A4 funding. */
const draftOriginalContributions: Builder = (input) => [
  ...mediaNoveltyBlocks(input),
  ...originalityBlocks(input),
  ...uscisAcknowledgmentBlocks(input),
  ...fundingBlocks(input),
];

/** IV.B: B1-B10 in the reference order (perspective and F1000 removed). */
const draftMajorSignificance: Builder = (input) => majorSignificanceBlocks(input);

// --- Part 2 and VII ------------------------------------------------------------

const draftSustainedAcclaim: Builder = (input) => sustainedAcclaimBlocks(input);
const draftTopOfField: Builder = (input) => topOfFieldBlocks(input);
const draftProspectiveBenefit: Builder = (input) => prospectiveBenefitBlocks(input);

// --- Generic (extensible criteria) ------------------------------------------

const draftGeneric: Builder = (input) => {
  const criterion = getCriterion(input.criterionKey);

  if (!criterion) {
    return [];
  }

  const blocks: DraftBlock[] = [];

  for (const inputSchema of criterion.inputs) {
    const value = input.inputs[inputSchema.id]?.trim();

    if (!value) {
      continue;
    }

    const evidenceIds = evidenceForInput(input, inputSchema.id);
    const runs: TextRun[] = [t(value)];

    if (evidenceIds.length > 0) {
      runs.push(t(" ["), exhibit(evidenceIds), t("]"));
    }

    blocks.push({ kind: "paragraph", runs });
  }

  for (const table of criterion.tables) {
    const rows = input.rowsByTable[table.key] ?? [];

    if (rows.length === 0) {
      continue;
    }

    blocks.push({
      kind: "table",
      table: {
        headers: [
          "No",
          ...visibleFields(table.fields).map((field) => field.id),
          "Evidence",
        ],
        rows: rows.map((row, index) => [
          [t(`${index + 1}`)],
          ...visibleFields(table.fields).map((field) => [t(row.values[field.id] ?? "")]),
          [exhibit(row.evidenceItemIds)],
        ]),
      },
    });
  }

  return blocks;
};

const BUILDERS: Record<string, Builder> = {
  [CRITERION_KEYS.continuedWork]: draftContinuedWork,
  [CRITERION_KEYS.judging]: judgingBlocks,
  [CRITERION_KEYS.authorship]: authorshipBlocks,
  [CRITERION_KEYS.originalContributions]: draftOriginalContributions,
  [CRITERION_KEYS.majorSignificance]: draftMajorSignificance,
  [CRITERION_KEYS.sustainedAcclaim]: draftSustainedAcclaim,
  [CRITERION_KEYS.topOfField]: draftTopOfField,
  [CRITERION_KEYS.prospectiveBenefit]: draftProspectiveBenefit,
};

// --- helpers ----------------------------------------------------------------

function policyExamples(
  input: DraftInput,
  options: {
    criterionKey: string;
    entityKind: "journal" | "conference";
    heading: string;
    conclusion: string;
    maxExamples?: number;
  },
): DraftBlock[] {
  const researchItems = input.evidence.filter(
    (item) =>
      item.deletedAt === null &&
      item.source === "agent_research" &&
      item.researchMeta !== null &&
      item.researchMeta.quote.trim().length > 0 &&
      item.criterionKeys.includes(options.criterionKey),
  );

  const rows =
    options.entityKind === "journal"
      ? (input.rowsByTable.publications ?? [])
      : (input.rowsByTable.presentations ?? []);
  const field = options.entityKind === "journal" ? "journal" : "conference";
  const verb =
    options.entityKind === "journal" ? "published in" : "presented at";
  const policyLabel =
    options.entityKind === "journal"
      ? "the journal's editorial policy"
      : "the conference's stated scope";

  const matchedAll = researchItems.filter((item) => {
    const query = (item.researchMeta?.query ?? "").trim().toLowerCase();

    if (!query || rows.length === 0) {
      return true;
    }

    return rows.some(
      (row) => (row.values[field] ?? "").trim().toLowerCase() === query,
    );
  });

  const matched =
    options.maxExamples !== undefined
      ? matchedAll.slice(0, options.maxExamples)
      : matchedAll;
  const blocks: DraftBlock[] = [];

  if (matched.length > 0) {
    blocks.push({ kind: "heading", level: 3, text: options.heading });
  }

  matched.forEach((item, index) => {
    const meta = item.researchMeta!;
    const entity = meta.query?.trim() || item.title;
    const paragraph: TextRun[] = [
      t(`Example ${index + 1}: `, { bold: true }),
      t(`${input.profile.fullName} ${verb} ${entity}. `),
      t(`According to ${policyLabel}, `),
      ...quoteRuns(meta.quote, meta.emphasisPhrase),
      t(" ["),
      exhibit([item.id]),
      t(`]. Given that ${entity} ${options.conclusion}`),
    ];

    blocks.push({ kind: "paragraph", runs: paragraph });
  });

  if (matched.length === 0 && rows.length > 0) {
    const entities = [
      ...new Set(
        rows
          .map((row) => row.values[field]?.trim())
          .filter((value): value is string => Boolean(value)),
      ),
    ];

    blocks.push({ kind: "heading", level: 3, text: options.heading });
    blocks.push({
      kind: "paragraph",
      runs: [
        t(
          `${input.profile.fullName} ${verb} ${entities.join(", ")}. Approve official policy language for each venue before filing; this preview lists the venues from the records table and does not invent quotations.`,
        ),
      ],
    });
  }

  return blocks;
}

function uniqueValues(rows: EvidenceRow[], field: string): number {
  const set = new Set<string>();

  for (const row of rows) {
    const value = row.values[field]?.trim().toLowerCase();

    if (value) {
      set.add(value);
    }
  }

  return set.size;
}

/**
 * Find evidence items that back a specific free-form input. Convention: an
 * evidence item declares an association to `${criterionKey}:${inputId}` in its
 * criterionKeys list, in addition to the plain criterion key.
 */
function evidenceForInput(input: DraftInput, inputId: string): string[] {
  const tag = `${input.criterionKey}:${inputId}`;

  return input.evidence
    .filter((item) => item.deletedAt === null && item.criterionKeys.includes(tag))
    .sort((a, b) => a.orderIndex - b.orderIndex)
    .map((item) => item.id);
}
