import { notFound, redirect } from "next/navigation";
import { AssembleView } from "@/components/workspace/AssembleView";
import { getAuth, requirePetitionOwner } from "@/lib/auth";
import { canExport } from "@/lib/documents/assemble";
import { loadAssembledPetition } from "@/lib/documents/load";
import { getInputs, getProfile, listEvidence, listRows } from "@/lib/db/repository";
import { resolveApplicantRecord, toApplicantProfile } from "@/lib/records/profile";
import { growChecklist } from "@/lib/records/grow";
import { buildStatus } from "@/lib/records/build-status";
import { GrowLetterChecklist } from "@/components/GrowLetterChecklist";
import { getServerLocale } from "@/lib/i18n/server";
import { translate } from "@/lib/i18n";

export const dynamic = "force-dynamic";

export default async function AssemblePage({
  params,
}: {
  params: { id: string };
}) {
  const auth = await getAuth();

  if (!auth) {
    redirect("/login");
  }

  if (!(await requirePetitionOwner(params.id))) {
    notFound();
  }

  const assembled = await loadAssembledPetition(auth.db, auth.userId, params.id);

  if (!assembled) {
    notFound();
  }

  const [rows, inputs, evidence, profile] = await Promise.all([
    listRows(auth.db, params.id),
    getInputs(auth.db, params.id),
    listEvidence(auth.db, params.id),
    getProfile(auth.db, auth.userId),
  ]);
  const locale = getServerLocale();
  const grow = growChecklist({
    rows,
    inputs,
    evidence,
    profile: toApplicantProfile(resolveApplicantRecord(inputs, profile)),
    status: buildStatus(params.id, inputs),
  });

  return (
    <div className="space-y-8">
      <AssembleView
        petitionId={params.id}
        // Image bytes are only needed for export; keep them off the client.
        petition={{ ...assembled, figureImages: undefined }}
        canExport={canExport(assembled)}
      />
      <GrowLetterChecklist petitionId={params.id} sections={grow} t={(key) => translate(locale, key)} />
    </div>
  );
}
