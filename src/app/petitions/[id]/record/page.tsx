import { notFound, redirect } from "next/navigation";
import { getAuth, requirePetitionOwner } from "@/lib/auth";
import { RecordWorkspace } from "@/components/workspace/RecordWorkspace";
import { upgradeLegacyPriorDecision } from "@/lib/records/mirrors";

export const dynamic = "force-dynamic";

export default async function RecordPage({ params }: { params: { id: string } }) {
  const auth = await getAuth();

  if (!auth) {
    redirect("/login");
  }

  if (!(await requirePetitionOwner(params.id))) {
    notFound();
  }

  // Petitions from before decisions were a list keep their one decision.
  await upgradeLegacyPriorDecision(auth.db, params.id).catch(() => undefined);

  return <RecordWorkspace petitionId={params.id} />;
}
