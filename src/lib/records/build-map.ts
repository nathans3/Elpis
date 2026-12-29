import { WORKS_WITHOUT_CLAUDE, type AgentJob, type JobStatus } from "@/lib/research/job-types";
import { jobHasInputs } from "@/lib/research/job-signature";
import type { EvidenceRow } from "@/lib/types";

/**
 * What the user gives Elpis, and which parts of the letter each thing builds.
 *
 * This is the one map between uploads and the letter: the overview shows it
 * ("Your 9 PMIDs build 14 parts: 8 in the letter, 3 being built, …"), every
 * part says why it is or is not in the letter, every setup step says what its
 * entries will build, and the automatic research runs exactly the steps the
 * uploads make possible. When a part or a source is added, add it here.
 */

export type SourceKey =
  | "profile"
  | "cv"
  | "employment_letter"
  | "pmids"
  | "presentations"
  | "reviews"
  | "boards"
  | "decisions"
  | "letters"
  | "news"
  | "benefit";

export interface SourceInfo {
  key: SourceKey;
  /** What it is, as the user knows it ("Your PMIDs"). */
  label: string;
  /** Where it is added. */
  where: string;
  /** The page (relative to the petition) where it is added. */
  href: string;
}

export const SOURCES: Record<SourceKey, SourceInfo> = {
  profile: { key: "profile", label: "Your details (name, field, employer)", where: "Setup → About you", href: "intake" },
  cv: { key: "cv", label: "Your CV", where: "Setup → About you", href: "intake" },
  employment_letter: { key: "employment_letter", label: "Your employment letter", where: "Setup → About you", href: "intake" },
  pmids: { key: "pmids", label: "Your publications (PMIDs)", where: "Setup → Publications", href: "intake" },
  presentations: { key: "presentations", label: "Your presentations", where: "Setup → Presentations", href: "intake" },
  reviews: { key: "reviews", label: "Your manuscript reviews", where: "Setup → Manuscript reviews", href: "intake" },
  boards: { key: "boards", label: "Your editorial board roles", where: "Judging the work of others", href: "agents/judging" },
  decisions: { key: "decisions", label: "Previous USCIS decisions", where: "Setup → About you", href: "intake" },
  letters: { key: "letters", label: "Recommendation letters", where: "Setup → About you", href: "intake" },
  news: { key: "news", label: "News articles about your work", where: "Your record → News coverage", href: "record" },
  benefit: { key: "benefit", label: "Your NIW approval or plans for future work", where: "Prospective U.S. benefit", href: "agents/prospective_benefit" },
};

/** How one part of the letter is built. */
export interface PartBuild {
  /** Any of these feeds the part (the part can be built once one is given). */
  from: SourceKey[];
  /** Automatic steps that build it from those sources, in order. */
  jobs: AgentJob[];
  /** Built by the publication pipeline (PubMed, iCite, Scimago) from the PMIDs. */
  pipeline?: boolean;
}

export const PART_BUILD: Record<string, PartBuild> = {
  continued_work_section: { from: ["profile", "employment_letter", "cv", "pmids"], jobs: [] },
  judging_section: { from: ["reviews", "boards", "decisions"], jobs: ["boards", "decisions"] },
  publications_table: { from: ["pmids"], jobs: [], pipeline: true },
  presentations_table: { from: ["presentations"], jobs: [] },
  authorship_uscis_prior: { from: ["decisions"], jobs: ["decisions"] },
  media_novelty: { from: ["pmids", "news"], jobs: ["news"] },
  journals_original: { from: ["pmids", "presentations"], jobs: ["journals", "conferences"] },
  original_uscis: { from: ["decisions"], jobs: ["decisions"] },
  funding_agencies: { from: ["pmids"], jobs: [], pipeline: true },
  media_commentary: { from: ["pmids", "news"], jobs: ["news"] },
  citation_history: { from: ["pmids"], jobs: ["citations"] },
  third_party_use: { from: ["pmids"], jobs: ["citations"] },
  expert_letters: { from: ["letters"], jobs: ["letters"] },
  journals_significance: { from: ["pmids"], jobs: ["journals"] },
  reviewer_selection: { from: ["reviews"], jobs: ["reviewers"] },
  selective_recognition: { from: ["pmids"], jobs: ["citations"] },
  rcr: { from: ["pmids"], jobs: ["citations", "references"], pipeline: true },
  semantic_scholar: { from: ["pmids"], jobs: ["references"], pipeline: true },
  fcr: { from: ["pmids"], jobs: ["dimensions"] },
  nobel_comparison: { from: ["pmids"], jobs: ["nobel"] },
  sustained_publications: { from: ["pmids"], jobs: [], pipeline: true },
  sustained_reviews: { from: ["reviews"], jobs: ["reviewers"] },
  leading_institutions: { from: ["cv", "employment_letter", "profile"], jobs: ["institutions"] },
  selective_journals: { from: ["pmids"], jobs: ["rates"] },
  ranking_journals: { from: ["pmids"], jobs: ["scholar"], pipeline: true },
  beamplot: { from: ["pmids"], jobs: ["citations"] },
  top_journal_reviews: { from: ["reviews"], jobs: ["scholar"] },
  peer_comparison: { from: ["pmids"], jobs: ["peers", "institutions"] },
  benefit_narrative: { from: ["benefit", "profile", "decisions"], jobs: [] },
};

/** Which sources the user has given. */
export function presentSources(rows: EvidenceRow[], inputs: Record<string, Record<string, string> | undefined>): Set<SourceKey> {
  const records = inputs.records ?? {};
  const benefit = inputs.prospective_benefit ?? {};
  const has = (table: string, withPdf = false) => rows.some((row) => row.tableKey === table && (!withPdf || row.evidenceItemIds.length > 0));
  const filled = (value: string | undefined) => Boolean((value ?? "").trim());
  const present = new Set<SourceKey>();

  if (filled(records.full_name) && (filled(records.field_of_expertise) || filled(records.employer))) present.add("profile");
  if (filled(records.cv)) present.add("cv");
  if (filled(records.employment_letter)) present.add("employment_letter");
  if (rows.some((row) => row.tableKey === "publications")) present.add("pmids");
  if (has("presentations")) present.add("presentations");
  if (has("manuscript_reviews")) present.add("reviews");
  if (has("editorial_boards")) present.add("boards");
  if (has("prior_petitions") || filled(records.prior_decision)) present.add("decisions");
  if (has("recommendation_letters", true)) present.add("letters");
  if (rows.some((row) => row.tableKey === "media_coverage" && row.values.source !== "elpis")) present.add("news");
  if (filled(benefit.niw_approval) || filled(benefit.benefit_evidence) || Object.entries(benefit).some(([key, value]) => !key.endsWith("_evidence") && key !== "niw_approval" && filled(value))) present.add("benefit");

  return present;
}

export type BuildState =
  /** In the letter now. */
  | "included"
  /** Its uploads are there and Elpis is (or will be) building it. */
  | "building"
  /** Its uploads are there, but the step that builds it needs Claude on the server. */
  | "needs_claude"
  /** Built as far as Elpis can: something only the user can do is left. */
  | "needs_you"
  /** Elpis looked and found nothing usable for it. */
  | "found_nothing"
  /** Nothing it is built from has been given yet. */
  | "needs_upload"
  /** The criterion is not claimed. */
  | "not_claimed";

export interface PartExplanation {
  state: BuildState;
  /** One plain sentence: why the part is (not) in the letter and what happens next. */
  reason: string;
  /** The sources that feed it (labels), given or not. */
  from: SourceKey[];
  /** The sources that feed it and are given. */
  given: SourceKey[];
}

export interface BuildContext {
  rows: EvidenceRow[];
  inputs: Record<string, Record<string, string> | undefined>;
  present: Set<SourceKey>;
  /** Status of every research job (null: never run). */
  jobs: Partial<Record<AgentJob, JobStatus | null>>;
  /** The publication pipeline is running now. */
  pipelineRunning: boolean;
  /** Claude is configured on the server. */
  claude: boolean;
  /** Fingerprints of the user's data per job, to tell a stale result from a current one. */
  signatures: Partial<Record<AgentJob, string>>;
}

const sourceList = (keys: SourceKey[]) => {
  const labels = keys.map((key) => SOURCES[key].label.replace(/^Your /, "your ").replace(/^(?=[A-Z])/, ""));

  return labels.length <= 1 ? (labels[0] ?? "") : `${labels.slice(0, -1).join(", ")} or ${labels.at(-1)}`;
};

/** Why a part is (not) in the letter, from what was uploaded and what the automatic steps did. */
export function explainPart(
  taskId: string,
  draft: { included: boolean; claimed: boolean; needs: string[] },
  ctx: BuildContext,
): PartExplanation {
  const build = PART_BUILD[taskId] ?? { from: [], jobs: [] };
  const given = build.from.filter((key) => ctx.present.has(key));
  const base = { from: build.from, given };

  if (!draft.claimed) {
    return { ...base, state: "not_claimed", reason: "You left this criterion out of the petition." };
  }

  if (draft.included) {
    return {
      ...base,
      state: "included",
      reason: draft.needs[0] ?? (given.length > 0 ? `Built from ${sourceList(given)}.` : "In the letter."),
    };
  }

  if (given.length === 0) {
    return {
      ...base,
      state: "needs_upload",
      reason: build.from.length > 0 ? `Built from ${sourceList(build.from)}: add ${build.from.length === 1 ? "it" : "one of them"} and Elpis builds this part.` : draft.needs[0] ?? "Nothing has been added for this part yet.",
    };
  }

  // Steps that could build it from what was given.
  const runnable = build.jobs.filter((job) => jobHasInputs(job, ctx.rows, ctx.inputs));
  const statuses = runnable.map((job) => ({ job, status: ctx.jobs[job] ?? null }));
  const live = (status: JobStatus | null) => status?.state === "running" && Boolean(status.leaseUntil) && Date.parse(status.leaseUntil!) > Date.now();
  const stale = (job: AgentJob, status: JobStatus | null) =>
    !status || (status.signature !== undefined && ctx.signatures[job] !== undefined && status.signature !== ctx.signatures[job]);

  if ((build.pipeline && ctx.pipelineRunning) || statuses.some(({ status }) => live(status))) {
    return { ...base, state: "building", reason: `Elpis is building this from ${sourceList(given)} now.` };
  }

  const needClaude = statuses.filter(({ status }) => status?.state === "needs_claude");

  if (needClaude.length > 0 || (!ctx.claude && runnable.length > 0 && statuses.every(({ status }) => !status) && runnable.every((job) => !WORKS_WITHOUT_CLAUDE.has(job)))) {
    return {
      ...base,
      state: "needs_claude",
      reason: `Elpis can build this from ${sourceList(given)}, but this step reads web pages with Claude: add ANTHROPIC_API_KEY to the server and it runs by itself.`,
    };
  }

  if (statuses.some(({ job, status }) => stale(job, status))) {
    return { ...base, state: "building", reason: `Your ${sourceList(given).replace(/^your /, "")} changed or ${runnable.length === 1 ? "this step has" : "these steps have"} not run yet: Elpis builds this part next.` };
  }

  // Everything ran: what is left is for the user, or nothing was found.
  const userNeeds = [...draft.needs, ...statuses.flatMap(({ status }) => status?.needs ?? [])];

  if (userNeeds.length > 0) {
    return { ...base, state: "needs_you", reason: userNeeds[0]! };
  }

  const lastLines = statuses.map(({ status }) => status?.log.at(-1) ?? status?.message ?? "").filter(Boolean);

  if (runnable.length > 0) {
    return {
      ...base,
      state: "found_nothing",
      reason: lastLines[0] ? `Elpis looked but found nothing it could file for this part: ${lastLines[0]}` : "Elpis looked but found nothing it could file for this part.",
    };
  }

  return { ...base, state: "needs_you", reason: `Add more detail to ${sourceList(given)} to build this part.` };
}

/** Every research job the given uploads make possible (what "build my petition" runs). */
export function jobsFor(rows: EvidenceRow[], inputs: Record<string, Record<string, string> | undefined>): AgentJob[] {
  const order: AgentJob[] = ["decisions", "journals", "conferences", "boards", "reviewers", "rates", "scholar", "news", "citations", "dimensions", "nobel", "peers", "institutions", "references", "letters"];

  return order.filter((job) => jobHasInputs(job, rows, inputs));
}

/** The parts each source builds (for the setup steps: "From these, Elpis builds …"). */
export function partsBuiltFrom(source: SourceKey): string[] {
  return Object.entries(PART_BUILD)
    .filter(([, build]) => build.from.includes(source))
    .map(([taskId]) => taskId);
}
