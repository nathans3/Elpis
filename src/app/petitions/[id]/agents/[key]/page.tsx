import { Suspense } from "react";
import { notFound } from "next/navigation";
import { AgentWorkspace } from "@/components/workspace/AgentWorkspace";
import { getCriterion } from "@/lib/criteria/registry";

export const dynamic = "force-dynamic";

export default function AgentPage({
  params,
}: {
  params: { id: string; key: string };
}) {
  if (!getCriterion(params.key)) {
    notFound();
  }

  return (
    <Suspense>
      <AgentWorkspace petitionId={params.id} criterionKey={params.key} />
    </Suspense>
  );
}
