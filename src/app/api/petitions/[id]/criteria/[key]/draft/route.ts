import { requirePetitionOwner } from "@/lib/auth";
import { getTask } from "@/lib/agents/catalog";
import { runAgentJobs } from "@/lib/agents/runner";
import { getCriterion } from "@/lib/criteria/registry";
import { listDrafts } from "@/lib/db/repository";
import { fail, guard, notFound, ok, unauthorized } from "@/lib/api/respond";

/** Return the saved draft for a criterion or a nested task. */
export async function GET(
  request: Request,
  { params }: { params: { id: string; key: string } },
) {
  return guard(async () => {
    const auth = await requirePetitionOwner(params.id);

    if (!auth) {
      return unauthorized();
    }

    const url = new URL(request.url);
    const taskId = url.searchParams.get("task");
    const drafts = await listDrafts(auth.db, params.id);

    if (taskId) {
      const draft = drafts.find(
        (entry) => entry.criterionKey === `task:${params.key}:${taskId}`,
      );

      return ok(draft ?? null);
    }

    const draft = drafts.find((entry) => entry.criterionKey === params.key);

    return ok(draft ?? null);
  });
}

/**
 * Run one nested task, every task in this agent, or (with scope=all) the
 * full checklist. Jobs are rerunnable; later runs overwrite unlocked results.
 */
export async function POST(
  request: Request,
  { params }: { params: { id: string; key: string } },
) {
  return guard(async () => {
    const auth = await requirePetitionOwner(params.id);

    if (!auth) {
      return unauthorized();
    }

    if (params.key !== "all" && !getCriterion(params.key)) {
      return notFound();
    }

    const body = (await request.json().catch(() => ({}))) as {
      taskId?: string;
      scope?: "task" | "section" | "all";
    };

    const scope =
      body.scope ??
      (params.key === "all" ? "all" : body.taskId ? "task" : "section");

    const taskId = body.taskId;
    const knownTask = taskId ? getTask(params.key, taskId) : undefined;

    if (scope === "task" && taskId && !knownTask) {
      return fail("unknown_task", 404, "unknown_task");
    }

    const result = await runAgentJobs(auth.db, {
      petitionId: params.id,
      userId: auth.userId,
      criterionKey: params.key === "all" ? undefined : params.key,
      taskId: body.taskId,
      scope,
    });

    if (result.results.length === 0) {
      return fail("unknown_task", 404, "unknown_task");
    }

    const primary =
      (body.taskId
        ? result.results.find((entry) => entry.taskId === body.taskId)?.draft
        : result.drafts[0]) ?? result.results[0]!.draft;

    return ok({
      draft: primary,
      results: result.results.map((entry) => ({
        taskId: entry.taskId,
        criterionKey: entry.criterionKey,
        status: entry.status,
      })),
    });
  });
}

// Running a whole section re-reads every table and may call the AI provider.
export const maxDuration = 300;
export const dynamic = "force-dynamic";
