"use client";

import { useEffect, useRef } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { softSpring } from "@/components/motion";

export interface GuideContent {
  title: string;
  why: string;
  need: string[];
  steps: string[];
  tip: string;
}

export function StepGuide({
  open,
  onClose,
  stepNumber,
  totalSteps,
  guide,
  isLast,
}: {
  open: boolean;
  onClose: () => void;
  stepNumber: number;
  totalSteps: number;
  guide: GuideContent;
  isLast: boolean;
}) {
  const panelRef = useRef<HTMLDivElement>(null);

  // Open at the top: focus the dialog itself (not the button at the bottom).
  useEffect(() => {
    if (!open) return;
    const frame = requestAnimationFrame(() => {
      if (panelRef.current) {
        panelRef.current.scrollTop = 0;
        panelRef.current.focus({ preventScroll: true });
      }
    });
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("keydown", onKey);
    };
  }, [open, onClose]);

  return (
    <AnimatePresence>
      {open ? (
        <motion.div
          className="fixed inset-0 z-50 flex items-end justify-center p-4 sm:items-center"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
        >
          <div className="absolute inset-0 bg-ink/30" onClick={onClose} />
          <motion.div
            ref={panelRef}
            tabIndex={-1}
            role="dialog"
            aria-modal="true"
            aria-labelledby="step-guide-title"
            className="card relative flex max-h-[92vh] w-full max-w-3xl flex-col overflow-hidden outline-none"
            initial={{ opacity: 0, y: 24, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 12, scale: 0.98 }}
            transition={softSpring}
          >
            <div className="min-h-0 flex-1 overflow-y-auto px-6 pt-6 sm:px-8 sm:pt-7">
            <div className="flex items-center gap-1.5">
              {Array.from({ length: totalSteps }).map((_, i) => (
                <span
                  key={i}
                  className={`h-1 flex-1 rounded-full ${i < stepNumber ? "bg-brand-600" : "bg-stone-200"}`}
                />
              ))}
            </div>

            <p className="eyebrow mt-4">
              Step {stepNumber} of {totalSteps} · How this works
            </p>
            <h2 id="step-guide-title" className="mt-1.5 font-serif text-[26px] leading-tight text-ink">
              {guide.title}
            </h2>
            <p className="mt-2 text-sm leading-relaxed text-ink-soft">{guide.why}</p>

            <div className="mt-5 grid gap-5 sm:grid-cols-[1fr_1.25fr]">
            <div className="self-start rounded-[12px] border border-[color:var(--hairline)] bg-paper p-4">
              <p className="text-[13px] font-medium text-ink-faint">Have ready</p>
              <ul className="mt-2 space-y-1.5">
                {guide.need.map((n) => (
                  <li key={n} className="flex gap-2 text-sm text-ink-soft">
                    <span className="mt-[7px] h-1.5 w-1.5 shrink-0 rounded-full bg-emerald-500" />
                    {n}
                  </li>
                ))}
              </ul>
            </div>

            <ol className="space-y-2.5">
              {guide.steps.map((s, i) => (
                <li key={s} className="flex gap-3 text-sm leading-relaxed text-ink-soft">
                  <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-brand-50 text-[13px] font-medium text-brand-700 ring-1 ring-brand-200">
                    {i + 1}
                  </span>
                  <span className="pt-0.5">{s}</span>
                </li>
              ))}
            </ol>
            </div>

            <p className="mb-6 mt-5 rounded-xl bg-amber-50/80 px-4 py-3 text-[13px] leading-relaxed text-amber-900 ring-1 ring-amber-200/70">
              <span className="font-semibold">Tip: </span>
              {guide.tip}
            </p>

            </div>

            <div className="sticky bottom-0 flex items-center justify-between gap-3 border-t border-[color:var(--hairline)] bg-white px-6 py-4 sm:px-8">
              <p className="text-xs text-ink-faint">
                {isLast ? "Last step. Your entries become tables in your petition." : "You can skip a step and come back later."}
              </p>
              <button type="button" className="btn-primary px-5" onClick={onClose}>
                Got it
              </button>
            </div>
          </motion.div>
        </motion.div>
      ) : null}
    </AnimatePresence>
  );
}
