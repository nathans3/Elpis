import Link from "next/link";
import { redirect } from "next/navigation";
import { AppHeader } from "@/components/AppHeader";
import { NewPetitionForm } from "@/components/NewPetitionForm";
import { LoadSampleButton } from "@/components/LoadSampleButton";
import { DeletePetitionButton } from "@/components/DeletePetitionButton";
import { FadeUp, Stagger } from "@/components/motion";
import { getAuth } from "@/lib/auth";
import { getInputs, listPetitions, listRows } from "@/lib/db/repository";
import { INTAKE_KEY, intakeFinished } from "@/lib/records/intake-state";
import { getServerLocale } from "@/lib/i18n/server";
import { translate } from "@/lib/i18n";
import { isDemoSession } from "@/lib/demo/session";

export const dynamic = "force-dynamic";

const INTAKE_TABLES = ["publications", "presentations", "manuscript_reviews"] as const;

export default async function DashboardPage() {
  const auth = await getAuth();

  if (!auth) {
    redirect("/login");
  }

  const locale = getServerLocale();
  const t = (key: string) => translate(locale, key);
  const petitions = await listPetitions(auth.db);
  const demo = isDemoSession();

  const rowsByPetition = await Promise.all(petitions.map((p) => listRows(auth.db, p.id)));
  // Unfinished setup reopens where the user left off.
  const setupDone = await Promise.all(
    petitions.map(async (p, i) => intakeFinished((await getInputs(auth.db, p.id))[INTAKE_KEY], (rowsByPetition[i] ?? []).length)),
  );

  return (
    <div className="relative min-h-screen">
      <AppHeader />

      <main className="mx-auto max-w-6xl px-4 pb-20 pt-12 sm:px-6">
        <Stagger className="space-y-10">
          <FadeUp>
            <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
              <div>
                <p className="eyebrow">{t("app.name")} · Workspace</p>
                <h1 className="mt-3 font-serif text-5xl leading-none tracking-tight text-ink sm:text-6xl">
                  {t("dashboard.title")}
                </h1>
              </div>
              {demo ? (
                <p className="inline-flex items-center gap-2 self-start rounded-[6px] border border-[color:var(--hairline)] bg-paper-raised px-3 py-1.5 font-mono text-[12px] uppercase tracking-[0.06em] text-ink-soft sm:self-auto">
                  <span className="h-1.5 w-1.5 rounded-full bg-brand-600" />
                  {t("dashboard.demoBanner")}
                </p>
              ) : null}
            </div>
          </FadeUp>

          <div className="card grid gap-8 p-6 sm:p-8 md:grid-cols-2">
            <div>
              <h2 className="font-serif text-3xl leading-tight text-ink">Start a new petition</h2>
              <p className="mb-6 mt-2 max-w-sm text-[16px] leading-relaxed text-ink-soft">
                You&apos;ll go straight into intake: your details, then your papers&apos; PMIDs, presentations and manuscript reviews.
              </p>
              <NewPetitionForm />
            </div>
            <div className="border-t border-[color:var(--hairline)] pt-6 md:border-l md:border-t-0 md:pl-8 md:pt-0">
              <h2 className="font-serif text-3xl leading-tight text-ink">See a finished letter</h2>
              <p className="mb-6 mt-2 max-w-sm text-[16px] leading-relaxed text-ink-soft">
                A fictional researcher with every section filled: about 40 pages, every exhibit numbered.
              </p>
              <LoadSampleButton />
            </div>
          </div>

          <FadeUp>
            <div className="mb-4 flex items-baseline justify-between">
              <h2 className="font-serif text-3xl text-ink">Recent</h2>
              <span className="text-[13px] text-ink-faint">{petitions.length} total</span>
            </div>

            {petitions.length === 0 ? (
              <p className="rounded-[20px] border border-dashed border-[color:var(--hairline-strong)] px-4 py-16 text-center text-sm text-ink-soft">
                {t("dashboard.empty")}
              </p>
            ) : (
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {petitions.map((petition, i) => {
                  const rows = rowsByPetition[i] ?? [];
                  const filled = INTAKE_TABLES.filter((k) => rows.some((r) => r.tableKey === k)).length;
                  const pct = Math.round((filled / INTAKE_TABLES.length) * 100);

                  // The whole card is the link (an overlay), so the Delete button can sit on top of it.
                  return (
                    <div key={petition.id} className="card card-hover group relative flex flex-col p-5">
                      <Link
                        href={setupDone[i] ? `/petitions/${petition.id}` : `/petitions/${petition.id}/intake`}
                        className="absolute inset-0 rounded-[inherit]"
                        aria-label={petition.title}
                      />
                      <div className="flex items-start justify-between gap-3">
                        <span className="flex h-10 w-10 items-center justify-center rounded-[6px] bg-ink font-mono text-[15px] text-white">
                          {petition.title.replace(/^EB-1A Petition\s*[—-]?\s*/i, "").charAt(0).toUpperCase() || "E"}
                        </span>
                        <span className="badge bg-stone-900/[0.05] text-ink-faint">
                          {petition.status}
                        </span>
                      </div>
                      <p className="mt-5 line-clamp-2 font-medium leading-snug text-ink">{petition.title}</p>
                      <div className="mt-auto pt-6">
                        <div className="flex items-center justify-between text-xs text-ink-faint">
                          <span>Intake</span>
                          <span>{rows.length} rows · {pct}%</span>
                        </div>
                        <div className="mt-2 h-1 overflow-hidden rounded-full bg-ink/10">
                          <div
                            className="h-full rounded-full bg-ink"
                            style={{ width: `${Math.max(pct, 4)}%` }}
                          />
                        </div>
                        <div className="mt-4 flex items-center justify-between">
                          <p className="flex items-center gap-1 text-[15px] font-medium text-brand-700">
                            {rows.length === 0 ? t("intake.start") : t("dashboard.open")}
                            <span className="transition-transform duration-300 group-hover:translate-x-1">→</span>
                          </p>
                          <DeletePetitionButton petitionId={petition.id} title={petition.title} />
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </FadeUp>
        </Stagger>
      </main>
    </div>
  );
}
