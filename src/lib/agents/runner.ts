import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { SectionDraft } from "@/lib/types";
import {
  AGENT_TASKS,
  getTask,
  listTasksFor,
  parseTaskDraftKey,
  taskDraftKey,
  type AgentTaskDefinition,
  type TaskRunStatus,
} from "@/lib/agents/catalog";
import { getAiProvider } from "@/lib/ai/provider";
import { getCriterion } from "@/lib/criteria/registry";
import { evaluateCompletion } from "@/lib/criteria/completion";
import { buildDraftInput } from "@/lib/drafting/build";
import { draftSection, draftTask } from "@/lib/drafting/engine";
import { listDrafts, saveDraft, writeAudit } from "@/lib/db/repository";

export type AgentRunScope = "task" | "section" | "all";

export interface AgentRunRequest {
  petitionId: string;
  userId: string;
  criterionKey?: string;
  taskId?: string;
  scope: AgentRunScope;
}

export interface TaskRunResult {
  taskId: string;
  criterionKey: string;
  status: TaskRunStatus;
  draft: SectionDraft;
}

export interface AgentRunResult {
  scope: AgentRunScope;
  results: TaskRunResult[];
  drafts: SectionDraft[];
}

function heuristicStatus(
  task: AgentTaskDefinition,
  draft: SectionDraft,
  complete: boolean,
): TaskRunStatus {
  if (draft.blocks.length === 0) {
    return "fail";
  }

  if (
    !complete ||
    draft.warnings.some(
      (warning) => warning.level === "critical" || warning.code === "needs_input",
    )
  ) {
    return "needs_review";
  }

  return "pass";
}

async function runOneTask(
  db: SupabaseClient,
  userId: string,
  petitionId: string,
  task: AgentTaskDefinition,
): Promise<TaskRunResult> {
  const input = await buildDraftInput(db, userId, petitionId, task.criterionKey);
  const completion = evaluateCompletion({
    criterionKey: task.criterionKey,
    inputs: input.inputs,
    rowsByTable: input.rowsByTable,
  });

  const provider = getAiProvider();
  const analysis = await provider.complete({
    promptId: `task.${task.kind}`,
    promptVersion: "2026.09",
    system:
      "Classify this EB-1A checklist task. Do not invent quotations or facts. Return a short status note only.",
    facts: {
      taskId: task.id,
      kind: task.kind,
      complete: completion.complete,
      tableKeys: Object.keys(input.rowsByTable),
      rowCounts: Object.fromEntries(
        Object.entries(input.rowsByTable).map(([key, rows]) => [
          key,
          rows.length,
        ]),
      ),
    },
  });

  const draft = draftTask(task, input);

  if (analysis.text.trim().length > 0) {
    draft.warnings.push({
      level: "info",
      message: analysis.text.trim().slice(0, 500),
    });
  }

  const status = heuristicStatus(task, draft, completion.complete);
  draft.criterionKey = taskDraftKey(task.criterionKey, task.id);

  if (status === "needs_review") {
    draft.status = "needs_review";
  }

  await saveDraft(db, petitionId, draft);

  return {
    taskId: task.id,
    criterionKey: task.criterionKey,
    status,
    draft,
  };
}

async function persistMergedSection(
  db: SupabaseClient,
  petitionId: string,
  criterionKey: string,
  userId: string,
): Promise<SectionDraft> {
  const input = await buildDraftInput(db, userId, petitionId, criterionKey);
  const merged = draftSection(input);
  await saveDraft(db, petitionId, merged);

  return merged;
}

function resolveTasks(request: AgentRunRequest): AgentTaskDefinition[] {
  if (request.scope === "all") {
    return listTasksForAll();
  }

  if (request.scope === "task") {
    if (!request.criterionKey || !request.taskId) {
      return [];
    }

    const task = getTask(request.criterionKey, request.taskId);

    return task ? [task] : [];
  }

  if (!request.criterionKey) {
    return [];
  }

  return listTasksFor(request.criterionKey);
}

function listTasksForAll(): AgentTaskDefinition[] {
  return AGENT_TASKS;
}

/**
 * Run one task, every task in a criterion (section), or the full checklist.
 * Each job uses the same pipeline: load petition context, analyze, render
 * grounded HTML/blocks, persist. Results can be re-run at any time.
 */
export async function runAgentJobs(
  db: SupabaseClient,
  request: AgentRunRequest,
): Promise<AgentRunResult> {
  const tasks = resolveTasks(request);

  if (tasks.length === 0) {
    return { scope: request.scope, results: [], drafts: [] };
  }

  const results: TaskRunResult[] = [];

  for (const task of tasks) {
    results.push(
      await runOneTask(db, request.userId, request.petitionId, task),
    );
  }

  const criterionKeys = [...new Set(results.map((result) => result.criterionKey))];
  const drafts: SectionDraft[] = [];

  for (const criterionKey of criterionKeys) {
    drafts.push(
      await persistMergedSection(
        db,
        request.petitionId,
        criterionKey,
        request.userId,
      ),
    );
  }

  await writeAudit(db, {
    petitionId: request.petitionId,
    actorId: request.userId,
    action: "agents.run",
    detail: {
      scope: request.scope,
      taskIds: results.map((result) => result.taskId),
    },
  });

  return { scope: request.scope, results, drafts };
}

export function isTaskDraftKey(key: string): boolean {
  return parseTaskDraftKey(key) !== null;
}

export async function loadTaskDraft(
  db: SupabaseClient,
  petitionId: string,
  criterionKey: string,
  taskId: string,
): Promise<SectionDraft | null> {
  const drafts = await listDrafts(db, petitionId);
  const key = taskDraftKey(criterionKey, taskId);

  return drafts.find((draft) => draft.criterionKey === key) ?? null;
}

export { getCriterion };
