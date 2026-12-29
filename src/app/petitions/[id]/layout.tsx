import { Suspense } from "react";
import { notFound, redirect } from "next/navigation";
import { AppHeader } from "@/components/AppHeader";
import { PetitionNav, type NavCriterion } from "@/components/PetitionNav";
import { requirePetitionOwner } from "@/lib/auth";
import { getAuth } from "@/lib/auth";
import {
  getInputs,
  getPetition,
  listDrafts,
  listRows,
} from "@/lib/db/repository";
import { listCriteria } from "@/lib/criteria/registry";
import { evaluateCompletion, rowsForCriterion } from "@/lib/criteria/completion";
import { listNavTasksFor } from "@/lib/agents/catalog";

export const dynamic = "force-dynamic";

export default async function PetitionLayout({
  children,
  params,
}: {
  children: React.ReactNode;
  params: { id: string };
}) {
  const auth = await getAuth();

  if (!auth) {
    redirect("/login");
  }

  const owner = await requirePetitionOwner(params.id);

  if (!owner) {
    notFound();
  }

  const petition = await getPetition(auth.db, params.id);

  if (!petition) {
    notFound();
  }

  const [inputs, rows, drafts] = await Promise.all([
    getInputs(auth.db, params.id),
    listRows(auth.db, params.id),
    listDrafts(auth.db, params.id),
  ]);

  const draftKeys = new Set(
    drafts.filter((draft) => draft.blocks.length > 0).map((d) => d.criterionKey),
  );

  const criteria: NavCriterion[] = listCriteria().map((criterion) => {
    const completion = evaluateCompletion({
      criterionKey: criterion.key,
      inputs: inputs[criterion.key] ?? {},
      rowsByTable: rowsForCriterion(criterion.key, rows),
    });
    const tasks = listNavTasksFor(criterion.key);

    return {
      key: criterion.key,
      titleKey: criterion.titleKey,
      maturity: criterion.maturity,
      complete: completion.complete,
      hasDraft: draftKeys.has(criterion.key),
      tasks: tasks.map((task) => ({
        id: task.id,
        titleKey: task.titleKey,
        hasDraft: draftKeys.has(`task:${criterion.key}:${task.id}`),
      })),
    };
  });

  return (
    <div className="relative min-h-screen">
      <AppHeader />
      <div className="mx-auto flex max-w-7xl gap-8 px-4 py-8 sm:px-6">
        <aside className="hidden w-72 shrink-0 lg:block">
          <div className="card sticky top-24 max-h-[calc(100vh-7rem)] overflow-y-auto p-3">
            <div className="mb-2 px-3 pt-2">
              <p className="eyebrow">Petition</p>
              <p className="mt-1.5 font-serif text-xl leading-tight text-ink">{petition.title}</p>
            </div>
            <Suspense>
              <PetitionNav petitionId={params.id} criteria={criteria} />
            </Suspense>
          </div>
        </aside>
        <main className="min-w-0 flex-1">{children}</main>
      </div>
    </div>
  );
}
