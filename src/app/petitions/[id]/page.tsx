import Link from "next/link";
import { redirect } from "next/navigation";
import { ClaimsPanel } from "@/components/ClaimsPanel";
import { getAuth, requirePetitionOwner } from "@/lib/auth";
import { getInputs, getProfile, listEvidence, listRows } from "@/lib/db/repository";
import { listCriteria } from "@/lib/criteria/registry";
import { groupRowsByTable } from "@/lib/drafting/context";
import { draftSection } from "@/lib/drafting/engine";
import { resolveApplicantRecord, toApplicantProfile } from "@/lib/records/profile";
import { CLAIMS } from "@/lib/criteria/registry";
import { readClaims } from "@/lib/records/claims";
import { sectionCards } from "@/lib/records/status";
import { STANDARD_REFERENCES, standardReferenceTag } from "@/lib/references/standard";
import { getServerLocale } from "@/lib/i18n/server";
import { GrowLetterChecklist } from "@/components/GrowLetterChecklist";
import { growChecklist, sourceSummary } from "@/lib/records/grow";
import { EvidenceMap } from "@/components/EvidenceMap";
import { AutoBuild } from "@/components/AutoBuild";
import { jobsFor } from "@/lib/records/build-map";
import { jobSignature } from "@/lib/research/job-signature";
import type { AgentJob } from "@/lib/research/job-types";
import { buildStatus } from "@/lib/records/build-status";
import { attentionItems } from "@/lib/records/attention";
import { INTAKE_KEY, INTAKE_STEP_LABEL, intakeFinished, readIntakeState } from "@/lib/records/intake-state";
import { translate } from "@/lib/i18n";

export const dynamic = "force-dynamic";

export default async function PetitionDashboardPage({ params }: { params: { id: string } }) {
  const auth = await getAuth();

  if (!auth) {
    redirect("/login");
  }

  if (!(await requirePetitionOwner(params.id))) {
    redirect("/dashboard");
  }

  const [rows, inputs, evidence, profile] = await Promise.all([
    listRows(auth.db, params.id),
    getInputs(auth.db, params.id),
    listEvidence(auth.db, params.id),
    getProfile(auth.db, auth.userId),
  ]);
  // Section status comes from drafting the current record (as the export does),
  // never from a saved draft that may be out of date or missing.
  const applicant = toApplicantProfile(resolveApplicantRecord(inputs, profile));
  const rowsByTable = groupRowsByTable(rows);
  const activeEvidence = evidence.filter((item) => item.deletedAt === null);
  const drafts = listCriteria().map((criterion) =>
    draftSection({ criterionKey: criterion.key, profile: applicant, inputs: inputs[criterion.key] ?? {}, rowsByTable, evidence: activeEvidence }),
  );
  const locale = getServerLocale();
  const t = (key: string) => translate(locale, key);
  const claims = readClaims(inputs.claims);
  const cards = sectionCards(drafts, claims, new Set(CLAIMS.map((claim) => claim.key)));
  const count = (key: string) => rows.filter((row) => row.tableKey === key).length;
  const active = evidence.filter((item) => item.deletedAt === null);
  const referencesAttached = STANDARD_REFERENCES.filter((reference) =>
    active.some((item) => item.criterionKeys.includes(standardReferenceTag(reference.id))),
  ).length;
  const hasIntake = count("publications") + count("presentations") + count("manuscript_reviews") > 0;
  const base = `/petitions/${params.id}`;
  // What the automatic steps are doing, so every part can say why it is (not) in the letter.
  const status = buildStatus(params.id, inputs);
  const claude = status.claude;
  const grow = growChecklist({ rows, inputs, evidence: activeEvidence, profile: applicant, status });
  const sources = sourceSummary(grow);
  // Every step the uploads make possible runs while this page is open.
  const signatures = Object.fromEntries(jobsFor(rows, inputs).map((job) => [job, jobSignature(job, rows, inputs)])) as Partial<Record<AgentJob, string>>;
  const building = grow.some((section) => section.items.some((item) => item.build.state === "building"));
  const attention = attentionItems({ base, rows, inputs, evidence, label: t });
  const setupDone = intakeFinished(inputs[INTAKE_KEY], rows.length);
  const resumeAt = INTAKE_STEP_LABEL[readIntakeState(inputs[INTAKE_KEY]).step];

  return (
    <div className="space-y-8 pb-16">
      <div>
        <p className="eyebrow">{t("app.name")} · {t("dashboard.eyebrow")}</p>
        <h1 className="mt-3 font-serif text-4xl leading-[1.05] tracking-tight text-ink sm:text-5xl">
          {t("petitionDashboard.title")}
        </h1>
        <p className="mt-3 max-w-2xl text-sm text-ink-soft">{t("dashboard.body")}</p>
      </div>

      {!setupDone ? (
        <div className="card flex flex-wrap items-center justify-between gap-4 border-brand-200 bg-brand-50/40 p-5">
          <div>
            <p className="font-medium text-ink">Finish setting up your petition</p>
            <p className="mt-1 text-sm text-ink-soft">You were on {resumeAt}. Pick up where you left off.</p>
          </div>
          <Link href={`${base}/intake`} className="btn-primary">
            Continue setup →
          </Link>
        </div>
      ) : null}

      <section className="space-y-3">
        <h2 className="font-serif text-2xl text-ink">1. {t("dashboard.step.record")}</h2>
        <div className="card grid gap-4 p-5 sm:grid-cols-4">
          {[
            { label: t("intake.stepPublications"), value: count("publications") },
            { label: t("intake.stepPresentations"), value: count("presentations") },
            { label: t("intake.stepReviews"), value: count("manuscript_reviews") },
            { label: t("dashboard.references"), value: `${referencesAttached}/${STANDARD_REFERENCES.length}` },
          ].map((stat) => (
            <div key={stat.label}>
              <p className="truncate text-xs font-semibold text-ink-faint">{stat.label}</p>
              <p className="mt-2 font-serif text-3xl leading-none text-ink">{stat.value}</p>
            </div>
          ))}
        </div>
        {attention.length > 0 ? (
          <details className="card p-0">
            <summary className="flex cursor-pointer list-none items-center justify-between gap-3 px-5 py-4">
              <span className="flex items-center gap-2 text-sm font-medium text-ink">
                <span className="flex h-5 min-w-5 items-center justify-center rounded-full bg-amber-100 px-1.5 text-[12px] text-amber-900">{attention.length}</span>
                Needs your attention
              </span>
              <span className="text-xs text-ink-faint">Show</span>
            </summary>
            <ul className="divide-y divide-[color:var(--hairline)] border-t border-[color:var(--hairline)]">
              {attention.map((item) => (
                <li key={item.key} className="flex items-center justify-between gap-4 px-5 py-3 text-sm">
                  <span className="text-ink-soft">{item.text}</span>
                  <Link href={item.href} className="shrink-0 text-[13px] font-medium text-brand-700 hover:underline">
                    {item.action} →
                  </Link>
                </li>
              ))}
            </ul>
          </details>
        ) : hasIntake ? (
          <p className="text-sm text-emerald-700">✓ Nothing in your record needs your attention.</p>
        ) : null}
        <div className="flex flex-wrap items-center gap-3 text-sm">
          <Link href={`${base}/intake`} className={hasIntake ? "btn-secondary" : "btn-primary"}>
            {hasIntake ? "Edit setup" : `${t("intake.start")} →`}
          </Link>
          <Link href={`${base}/record`} className="btn-secondary">
            {t("dashboard.openRecord")}
          </Link>
        </div>
      </section>

      {setupDone || hasIntake ? <EvidenceMap petitionId={params.id} sources={sources} t={t} claude={claude} /> : null}
      {setupDone ? <AutoBuild petitionId={params.id} signatures={signatures} building={building} /> : null}

      <section className="space-y-3">
        <h2 className="font-serif text-2xl text-ink">2. {t("dashboard.step.sections")}</h2>
        <p className="text-sm text-ink-soft">{t("dashboard.sectionsBody")}</p>
        <ClaimsPanel petitionId={params.id} cards={cards} claims={claims} />
        <GrowLetterChecklist petitionId={params.id} sections={grow} t={t} />
      </section>

      <section className="space-y-3">
        <h2 className="font-serif text-2xl text-ink">3. {t("dashboard.step.assemble")}</h2>
        <Link href={`${base}/assemble`} className="btn-primary">
          {t("dashboard.openAssemble")} →
        </Link>
        <p className="text-xs text-ink-faint">{t("assemble.englishOnly")}</p>
      </section>
    </div>
  );
}
