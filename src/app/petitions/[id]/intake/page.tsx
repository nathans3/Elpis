import { notFound, redirect } from "next/navigation";
import { getAuth } from "@/lib/auth";
import { requirePetitionOwner } from "@/lib/auth";
import { getInputs, listEvidence, listRows } from "@/lib/db/repository";
import { missingProfileFields } from "@/lib/records/status";
import { IntakeWizard } from "@/components/IntakeWizard";
import { INTAKE_KEY, INTAKE_STEPS, readIntakeState, type IntakeStep } from "@/lib/records/intake-state";
import { upgradeLegacyPriorDecision } from "@/lib/records/mirrors";

export const dynamic = "force-dynamic";

export default async function IntakePage({
  params,
  searchParams,
}: {
  params: { id: string };
  /** ?step=publications&stage=review opens a step directly (from "Needs your attention"). */
  searchParams?: { step?: string; stage?: string };
}) {
  const auth = await getAuth();

  if (!auth) {
    redirect("/login");
  }

  const owner = await requirePetitionOwner(params.id);

  if (!owner) {
    notFound();
  }

  // Petitions from before decisions were a list keep their one decision.
  await upgradeLegacyPriorDecision(auth.db, params.id).catch(() => undefined);

  const [rows, inputs, evidence] = await Promise.all([
    listRows(auth.db, params.id),
    getInputs(auth.db, params.id),
    listEvidence(auth.db, params.id),
  ]);
  const record = inputs.records ?? {};
  const stored = inputs[INTAKE_KEY];
  const intake = readIntakeState(stored);

  // First visit (nothing saved yet): "About you" until its required facts are in.
  if (!stored?.step) {
    intake.step = missingProfileFields(record).length > 0 ? "profile" : "publications";
  }

  // Opening setup again after it was finished starts at the beginning.
  if (intake.completedAt) {
    intake.step = "profile";
    intake.stage = "entry";
  }

  const asked = searchParams?.step;

  if (asked && (INTAKE_STEPS as readonly string[]).includes(asked)) {
    intake.step = asked as IntakeStep;
    intake.stage = searchParams?.stage === "review" ? "review" : "entry";
  }

  return (
    <IntakeWizard
      petitionId={params.id}
      initialRows={rows}
      initialRecord={record}
      initialEvidence={evidence.filter((item) => item.deletedAt === null)}
      initialIntake={intake}
    />
  );
}
