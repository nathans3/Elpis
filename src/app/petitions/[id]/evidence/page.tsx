import { notFound, redirect } from "next/navigation";
import { EvidenceLibrary } from "@/components/workspace/EvidenceLibrary";
import { getAuth, requirePetitionOwner } from "@/lib/auth";
import { getProfile } from "@/lib/db/repository";

export const dynamic = "force-dynamic";

export default async function EvidencePage({ params }: { params: { id: string } }) {
  const auth = await getAuth();

  if (!auth) {
    redirect("/login");
  }

  if (!(await requirePetitionOwner(params.id))) {
    notFound();
  }

  // The account profile supplies the name when Your record has none yet.
  const profile = await getProfile(auth.db, auth.userId);

  return (
    <EvidenceLibrary
      petitionId={params.id}
      userProfile={profile ? { fullName: profile.fullName, field: profile.field ?? undefined } : null}
    />
  );
}
