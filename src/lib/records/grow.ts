import type { AgentTaskDefinition } from "@/lib/agents/catalog";
import { listNavTasksFor, listTasksFor } from "@/lib/agents/catalog";
import { evaluateCompletion, rowsForCriterion } from "@/lib/criteria/completion";
import { listCriteria } from "@/lib/criteria/registry";
import { draftTask } from "@/lib/drafting/engine";
import type { DraftInput } from "@/lib/drafting/context";
import { isIncluded, readClaims } from "@/lib/records/claims";
import { partStatus } from "@/lib/agents/part-status";
import type { DraftBlock, EvidenceItem, EvidenceRow } from "@/lib/types";
import { explainPart, presentSources, SOURCES, type BuildContext, type BuildState, type PartExplanation, type SourceKey, PART_BUILD } from "@/lib/records/build-map";
import { jobSignature } from "@/lib/research/job-signature";
import { AGENT_JOBS, type AgentJob } from "@/lib/research/job-types";

/**
 * "Grow your letter": every part the petition can contain, and whether it is
 * in the letter now, has something entered but is not complete, or has not
 * been started, with a link to the exact part. The reference letter runs to
 * 40+ pages because almost every one of these parts is filled.
 */

export type GrowState = "included" | "started" | "not_started" | "not_claimed";

export interface GrowItem {
  criterionKey: string;
  taskId: string;
  titleKey: string;
  state: GrowState;
  /** Why it is not in the letter yet (warnings from drafting this part). */
  needs: string[];
  /** Rough pages this part adds to the letter now. */
  pages: number;
  /** What it is built from and why it is (not) in the letter. */
  build: PartExplanation;
}

export interface GrowSection {
  criterionKey: string;
  titleKey: string;
  claimed: boolean;
  items: GrowItem[];
}

/** Rough printed length of some blocks (Crimson Text 11pt, the reference's layout). */
export function estimatePages(blocks: DraftBlock[]): number {
  let lines = 0;

  for (const block of blocks) {
    if (block.kind === "paragraph" || block.kind === "pullquote") {
      const words = block.runs.map((run) => run.text).join("").split(/\s+/).filter(Boolean).length;
      lines += Math.ceil(words / 13) + 1.2;
    } else if (block.kind === "heading") {
      lines += 2;
    } else if (block.kind === "table") {
      lines += 3 + block.table.rows.length * 1.6;
    } else if (block.kind === "bullets") {
      lines += block.items.length * 1.6;
    } else if (block.kind === "figure") {
      lines += 18;
    } else {
      lines += 2;
    }
  }

  return lines / 46;
}

/** What the automatic steps are doing (job statuses, pipeline, Claude on the server). */
export type BuildStatus = Pick<BuildContext, "jobs" | "pipelineRunning" | "claude">;

export function growChecklist(input: {
  rows: EvidenceRow[];
  inputs: Record<string, Record<string, string>>;
  evidence: EvidenceItem[];
  profile: DraftInput["profile"];
  status?: BuildStatus;
}): GrowSection[] {
  const claims = readClaims(input.inputs.claims);
  const ctx: BuildContext = {
    rows: input.rows,
    inputs: input.inputs,
    present: presentSources(input.rows, input.inputs),
    jobs: input.status?.jobs ?? {},
    pipelineRunning: input.status?.pipelineRunning ?? false,
    claude: input.status?.claude ?? true,
    signatures: Object.fromEntries(AGENT_JOBS.map((job) => [job, jobSignature(job, input.rows, input.inputs)])) as Partial<Record<AgentJob, string>>,
  };
  const evidence = input.evidence.filter((item) => item.deletedAt === null);
  const sections: GrowSection[] = [];

  for (const criterion of listCriteria()) {
    const claimed = isIncluded(criterion, claims);
    const rowsByTable = rowsForCriterion(criterion.key, input.rows);
    const allByTable: Record<string, EvidenceRow[]> = {};

    for (const row of input.rows) {
      (allByTable[row.tableKey] ??= []).push(row);
    }

    const draftInput: DraftInput = {
      criterionKey: criterion.key,
      profile: input.profile,
      inputs: input.inputs[criterion.key] ?? {},
      rowsByTable: { ...allByTable, ...rowsByTable },
      evidence,
    };
    const requirements = evaluateCompletion({
      criterionKey: criterion.key,
      inputs: input.inputs[criterion.key] ?? {},
      rowsByTable,
    }).requirements;
    const parts: AgentTaskDefinition[] = listNavTasksFor(criterion.key);
    const tasks = parts.length > 0 ? parts : listTasksFor(criterion.key).filter((task) => task.showInNav !== false).slice(0, 1);

    const items = tasks.map((task): GrowItem => {
      const draft = draftTask(task, draftInput);
      const pages = estimatePages(draft.blocks);
      const status = partStatus(task, requirements, input.rows, input.inputs[criterion.key] ?? {});
      const needs = [...new Set(draft.warnings.filter((warning) => warning.level !== "info").map((warning) => warning.message))].slice(0, 3);
      const state: GrowState = !claimed
        ? "not_claimed"
        : draft.blocks.length > 0
          ? "included"
          : status.tone === "todo" || status.tone === "done"
            ? "started"
            : "not_started";

      const build = explainPart(task.id, { included: claimed && draft.blocks.length > 0, claimed, needs }, ctx);

      return { criterionKey: criterion.key, taskId: task.id, titleKey: task.titleKey, state, needs, pages, build };
    });

    sections.push({ criterionKey: criterion.key, titleKey: criterion.titleKey, claimed, items });
  }

  return sections;
}

export interface SourceSummary {
  key: SourceKey;
  label: string;
  where: string;
  href: string;
  given: boolean;
  /** The parts this source feeds, by what happened to them. */
  parts: { criterionKey: string; taskId: string; titleKey: string; state: BuildState; reason: string }[];
}

/** For every kind of upload: which parts of the letter it builds, and how far each got. */
export function sourceSummary(sections: GrowSection[]): SourceSummary[] {
  const items = sections.flatMap((section) => section.items);

  return (Object.keys(SOURCES) as SourceKey[]).map((key) => {
    const parts = items
      .filter((item) => (PART_BUILD[item.taskId]?.from ?? []).includes(key))
      .map((item) => ({ criterionKey: item.criterionKey, taskId: item.taskId, titleKey: item.titleKey, state: item.build.state, reason: item.build.reason }));

    return { ...SOURCES[key], given: items.some((item) => item.build.given.includes(key)), parts };
  });
}
