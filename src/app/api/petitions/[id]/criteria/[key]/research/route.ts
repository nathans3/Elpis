import { requirePetitionOwner } from "@/lib/auth";
import { getCriterion } from "@/lib/criteria/registry";
import { listEvidence, listRows, writeAudit } from "@/lib/db/repository";
import {
  extractUniqueJournals,
  selectRepresentative,
} from "@/lib/research/journals";
import { getResearchProvider } from "@/lib/research/provider";
import { serverEnv } from "@/lib/env";
import { guard, notFound, ok, unauthorized } from "@/lib/api/respond";

/**
 * Build the research plan for a criterion's journal task: de-duplicate journals
 * across rows, select an explainable representative subset when the list is
 * long, and mark which journals already have an approved research source.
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

    const body = (await request.json().catch(() => ({}))) as { kind?: string };
    const criterion = getCriterion(params.key);
    const task =
      criterion?.researchTasks.find((entry) => entry.kind === body.kind) ??
      criterion?.researchTasks[0];

    if (!criterion || !task) {
      return notFound();
    }

    const ownerKey = task.sourceCriterionKey ?? params.key;
    const rows = await listRows(auth.db, params.id, ownerKey);
    const sourceRows = rows.filter((row) => row.tableKey === task.sourceTableKey);
    const journals = extractUniqueJournals(sourceRows, task.entityFieldId);
    const { selected, deferred } = selectRepresentative(
      journals,
      serverEnv.researchMaxJournals,
    );

    const evidence = await listEvidence(auth.db, params.id);
    const researched = new Set(
      evidence
        .filter(
          (item) =>
            item.deletedAt === null &&
            item.source === "agent_research" &&
            item.researchMeta !== null,
        )
        .map((item) =>
          (item.researchMeta?.query ?? "").trim().toLowerCase(),
        ),
    );

    const provider = getResearchProvider();
    const plan = await provider.buildPlan(selected);

    await writeAudit(auth.db, {
      petitionId: params.id,
      actorId: auth.userId,
      action: "research.plan",
      detail: {
        criterionKey: params.key,
        unique: journals.length,
        selected: selected.length,
      },
    });

    return ok({
      provider: provider.name,
      selected: plan.map((item) => ({
        journal: item.journal.name,
        frequency: item.journal.frequency,
        candidateUrl: item.candidateUrl,
        alreadyResearched: researched.has(item.journal.name.toLowerCase()),
      })),
      deferred: deferred.map((journal) => ({
        journal: journal.name,
        frequency: journal.frequency,
      })),
    });
  });
}
