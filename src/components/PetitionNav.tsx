"use client";

import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { motion } from "framer-motion";
import { spring } from "@/components/motion";
import { useI18n } from "@/lib/i18n/context";

export interface NavTask {
  id: string;
  titleKey: string;
  hasDraft: boolean;
}

export interface NavCriterion {
  key: string;
  titleKey: string;
  maturity: "template" | "extensible";
  complete: boolean;
  hasDraft: boolean;
  tasks: NavTask[];
}

/**
 * Left sidebar: expandable agent groups. Each criterion agent lists its nested
 * checklist tasks underneath.
 */
export function PetitionNav({
  petitionId,
  criteria,
}: {
  petitionId: string;
  criteria: NavCriterion[];
}) {
  const { t } = useI18n();
  const pathname = usePathname();
  const search = useSearchParams();
  const base = `/petitions/${petitionId}`;
  const activeTask = search.get("task");
  const [open, setOpen] = useState<Record<string, boolean>>({});

  useEffect(() => {
    const match = criteria.find((criterion) =>
      pathname.startsWith(`${base}/agents/${criterion.key}`),
    );

    if (match) {
      setOpen((current) => ({ ...current, [match.key]: true }));
    }
  }, [pathname, base, criteria]);

  return (
    <nav className="flex w-full flex-col gap-1 text-sm">
      <SideLink href={base} active={pathname === base} label={t("nav.dashboard")} />
      <SideLink
        href={`${base}/record`}
        active={pathname === `${base}/record`}
        label={t("nav.record")}
      />

      <p className="mb-1 mt-5 px-3 text-[13px] font-medium text-ink-faint">
        {t("nav.agents")}
      </p>
      {criteria.map((criterion) => {
        const href = `${base}/agents/${criterion.key}`;
        const isActive = pathname === href;
        const isOpen = open[criterion.key] ?? isActive;

        return (
          <div key={criterion.key}>
            <div className="flex items-stretch">
              <Link
                href={href}
                className={`relative flex min-w-0 flex-1 items-center justify-between rounded-xl px-3 py-2 transition ${
                  isActive && !activeTask
                    ? "font-semibold text-brand-800"
                    : "text-ink-soft hover:bg-ink/[0.05] hover:text-ink"
                }`}
              >
                {isActive && !activeTask ? <ActivePill /> : null}
                <span className="relative flex min-w-0 items-center gap-2">
                  <StatusDot complete={criterion.complete} hasDraft={criterion.hasDraft} />
                  <span className="truncate">{t(criterion.titleKey)}</span>
                </span>
              </Link>
              {criterion.tasks.length > 0 ? (
                <button
                  type="button"
                  className="rounded-xl px-2 text-ink-faint hover:bg-ink/[0.05]"
                  aria-expanded={isOpen}
                  onClick={() =>
                    setOpen((current) => ({
                      ...current,
                      [criterion.key]: !isOpen,
                    }))
                  }
                >
                  {isOpen ? "▾" : "▸"}
                </button>
              ) : null}
            </div>
            {isOpen && criterion.tasks.length > 0 ? (
              <div className="ml-4 mt-0.5 flex flex-col border-l border-stone-200 pl-2">
                {criterion.tasks.map((task) => {
                  const taskHref = `${href}?task=${task.id}`;
                  const taskActive = isActive && activeTask === task.id;

                  return (
                    <Link
                      key={task.id}
                      href={taskHref}
                      className={`relative rounded-lg px-2 py-1.5 text-xs transition ${
                        taskActive
                          ? "font-semibold text-brand-800"
                          : "text-ink-soft hover:bg-ink/[0.05] hover:text-ink"
                      }`}
                    >
                      {taskActive ? <ActivePill /> : null}
                      <span
                        className={`relative mr-2 inline-block h-1.5 w-1.5 rounded-full align-middle ${
                          task.hasDraft ? "bg-emerald-500" : "bg-slate-300"
                        }`}
                      />
                      <span className="relative">{t(task.titleKey)}</span>
                    </Link>
                  );
                })}
              </div>
            ) : null}
          </div>
        );
      })}

      <p className="mb-1 mt-5 px-3 text-[13px] font-medium text-ink-faint">
        {t("nav.assemble")}
      </p>
      <SideLink
        href={`${base}/evidence`}
        active={pathname === `${base}/evidence`}
        label={t("nav.evidence")}
      />
      <SideLink
        href={`${base}/assemble`}
        active={pathname === `${base}/assemble`}
        label={t("nav.assemble")}
      />
    </nav>
  );
}

function SideLink({
  href,
  active,
  label,
}: {
  href: string;
  active: boolean;
  label: string;
}) {
  return (
    <Link
      href={href}
      className={`relative rounded-xl px-3 py-2 transition ${
        active
          ? "font-semibold text-brand-800"
          : "text-ink-soft hover:bg-ink/[0.05] hover:text-ink"
      }`}
    >
      {active ? <ActivePill /> : null}
      <span className="relative">{label}</span>
    </Link>
  );
}

function StatusDot({
  complete,
  hasDraft,
}: {
  complete: boolean;
  hasDraft: boolean;
}) {
  const color = hasDraft
    ? "bg-emerald-500"
    : complete
      ? "bg-amber-400"
      : "bg-slate-300";

  return <span className={`h-2 w-2 shrink-0 rounded-full ${color}`} />;
}

function ActivePill() {
  return (
    <motion.span
      layoutId="petition-nav-active"
      transition={spring}
      className="absolute inset-0 rounded-[inherit] bg-paper-raised ring-1 ring-[color:var(--hairline-strong)]"
    />
  );
}
