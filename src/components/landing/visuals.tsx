"use client";

import { useEffect, useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";

/*
 * Moving product drawings for the landing page. Each loops calmly (a step
 * every ~1.6 s) and rests on its finished state under reduced motion. All
 * names and numbers are the fictional sample petition's.
 */

const ease = [0.22, 1, 0.36, 1] as const;

/** A step counter that advances on a timer (or rests on the last step). */
export function useStep(count: number, interval = 1600, active = true): number {
  const reduce = useReducedMotion();
  const [step, setStep] = useState(0);

  useEffect(() => {
    if (reduce || !active) {
      return;
    }

    const id = window.setInterval(() => setStep((value) => (value + 1) % count), interval);

    return () => window.clearInterval(id);
  }, [reduce, active, count, interval]);

  return reduce ? count - 1 : step;
}

/** "+" marks at the corners of a framed block. */
export function Corners() {
  const mark = "absolute h-2.5 w-2.5 text-ink-faint/70";
  const plus = (
    <svg viewBox="0 0 10 10" className="h-full w-full" aria-hidden>
      <path d="M5 0v10M0 5h10" stroke="currentColor" strokeWidth="1" />
    </svg>
  );

  return (
    <>
      <span className={`${mark} -left-[5.5px] -top-[5.5px]`}>{plus}</span>
      <span className={`${mark} -right-[5.5px] -top-[5.5px]`}>{plus}</span>
      <span className={`${mark} -bottom-[5.5px] -left-[5.5px]`}>{plus}</span>
      <span className={`${mark} -bottom-[5.5px] -right-[5.5px]`}>{plus}</span>
    </>
  );
}

/** A visual panel: tinted ground with a faint grid. */
export function Panel({ children, className = "", tone = "green" }: { children: React.ReactNode; className?: string; tone?: "green" | "plain" }) {
  return (
    <div
      className={`grid-bg relative overflow-hidden rounded-[8px] border border-[color:var(--hairline)] ${
        tone === "green" ? "bg-[#e3eee9]" : "bg-paper-raised"
      } ${className}`}
    >
      {children}
    </div>
  );
}

function DocCard({ title, kind, active }: { title: string; kind: string; active: boolean }) {
  return (
    <motion.div
      animate={{ x: active ? 18 : 0, borderColor: active ? "rgba(20,20,20,0.35)" : "rgba(20,20,20,0.12)" }}
      transition={{ duration: 0.5, ease }}
      className="relative w-[188px] rounded-[6px] border bg-white p-3"
    >
      <div className="flex items-center justify-between">
        <span className="font-mono text-[10.5px] uppercase tracking-[0.08em] text-ink-faint">{kind}</span>
        <span className="rounded-[3px] bg-[#fdecec] px-1 font-mono text-[10px] text-[#b42318]">PDF</span>
      </div>
      <p className="mt-2 text-[12.5px] leading-snug text-ink">{title}</p>
      <div className="mt-2 space-y-1">
        <div className="h-1 w-full rounded bg-stone-200" />
        <div className="h-1 w-4/5 rounded bg-stone-200" />
      </div>
    </motion.div>
  );
}

const HERO_DOCS = [
  { kind: "Review", title: "Confirmation of review · Cells, 2021", line: "I reviewed 21 manuscripts submitted to 13 journals" },
  { kind: "Publication", title: "Autophagy, 2024 · first author", line: "I authored 15 original research articles in peer-reviewed journals" },
  { kind: "Media", title: "EurekAlert! article on my paper", line: "News outlets highlighted the novelty of my findings" },
];

/** Hero: evidence PDFs move into the letter and get their exhibit numbers. */
export function EvidenceFlow() {
  const step = useStep(HERO_DOCS.length + 1, 1700);
  const placed = Math.min(step, HERO_DOCS.length);

  return (
    <Panel className="h-[460px] sm:h-[520px]">
      <div className="absolute left-5 top-5 font-mono text-[11px] uppercase tracking-[0.08em] text-ink-soft">Evidence</div>
      <div className="absolute right-5 top-5 font-mono text-[11px] uppercase tracking-[0.08em] text-ink-soft">
        Exhibits {placed}/{HERO_DOCS.length}
      </div>

      <div className="absolute left-5 top-14 hidden space-y-3 sm:left-8 sm:top-20 sm:block">
        {HERO_DOCS.map((doc, index) => (
          <DocCard key={doc.title} title={doc.title} kind={doc.kind} active={index === step} />
        ))}
      </div>


      <div className="absolute bottom-5 left-5 right-5 top-14 rounded-[6px] sm:left-auto sm:w-[52%] border border-[color:var(--hairline-strong)] bg-white px-5 py-5 font-letter text-[13px] leading-[1.45] text-[#2c2e35] sm:top-20">
        <p className="font-bold text-[#0e3692]">(II) Evidence of my participation as a judge of the work of others</p>
        <div className="mt-3 space-y-3">
          {HERO_DOCS.map((doc, index) => (
            <p key={doc.title}>
              {doc.line}{" "}
              <AnimatePresence>
                {index < placed ? (
                  <motion.span
                    key="ex"
                    initial={{ opacity: 0, backgroundColor: "rgba(52,211,153,0.45)" }}
                    animate={{ opacity: 1, backgroundColor: "rgba(52,211,153,0)" }}
                    exit={{ opacity: 0 }}
                    transition={{ duration: 0.9, ease }}
                    className="rounded-[2px] text-[#1a56db]"
                  >
                    [Exhibit {index + 1}]
                  </motion.span>
                ) : (
                  <span className="inline-block h-3 w-16 translate-y-0.5 rounded-[2px] bg-stone-100" />
                )}
              </AnimatePresence>
              .
            </p>
          ))}
        </div>
        <div className="mt-4 space-y-1.5">
          <div className="h-1.5 w-full rounded bg-stone-100" />
          <div className="h-1.5 w-11/12 rounded bg-stone-100" />
          <div className="h-1.5 w-3/4 rounded bg-stone-100" />
        </div>
      </div>
    </Panel>
  );
}

/** Step 1: a PMID is read from PubMed; fields fill one by one. */
export function PmidVisual({ active }: { active: boolean }) {
  const step = useStep(5, 1100, active);
  const fields = [
    ["Title", "Selective ER-phagy receptor protects neurons from proteotoxic stress"],
    ["Journal", "Autophagy"],
    ["Year", "2024"],
    ["Your author position", "1 · first author"],
  ];

  return (
    <div className="absolute inset-6 rounded-[6px] border border-[color:var(--hairline-strong)] bg-white p-5">
      <p className="font-mono text-[11px] uppercase tracking-[0.08em] text-ink-faint">PMID 38211874 · PubMed</p>
      <div className="mt-4 space-y-3">
        {fields.map(([label, value], index) => (
          <div key={label}>
            <p className="text-[12px] text-ink-faint">{label}</p>
            <div className="mt-1 flex min-h-[32px] items-center rounded-[4px] border border-[color:var(--hairline)] px-2.5 text-[13px]">
              <AnimatePresence mode="wait">
                {index < step ? (
                  <motion.span key="v" initial={{ opacity: 0, x: -4 }} animate={{ opacity: 1, x: 0 }} transition={{ duration: 0.35 }} className="truncate text-ink">
                    {value}
                  </motion.span>
                ) : (
                  <motion.span key="e" className="h-1.5 w-24 rounded bg-stone-100" />
                )}
              </AnimatePresence>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

/** Step 2: each row is read through and checked. */
export function CheckVisual({ active }: { active: boolean }) {
  const rows = [
    ["2021", "Cells"],
    ["2022", "Scientific Reports"],
    ["2023", "Autophagy"],
    ["2024", "Cell Death & Disease"],
  ];
  const step = useStep(rows.length + 2, 900, active);
  const done = Math.min(step, rows.length);

  return (
    <div className="absolute inset-6 rounded-[6px] border border-[color:var(--hairline-strong)] bg-white p-5">
      <p className="font-mono text-[11px] uppercase tracking-[0.08em] text-ink-faint">Manuscript reviews</p>
      <ul className="mt-3 divide-y divide-[color:var(--hairline)]">
        {rows.map(([year, journal], index) => (
          <li key={journal} className="flex items-center gap-3 py-2.5 text-[13px]">
            <span className="w-10 text-ink-faint">{year}</span>
            <span className="flex-1 text-ink">{journal}</span>
            <motion.span
              animate={{ opacity: index < done ? 1 : 0.15, scale: index < done ? 1 : 0.8 }}
              transition={{ duration: 0.3 }}
              className="flex h-5 w-5 items-center justify-center rounded-full bg-brand-700 text-[11px] text-white"
            >
              ✓
            </motion.span>
          </li>
        ))}
      </ul>
      <motion.div
        animate={{ opacity: done === rows.length ? 1 : 0.35 }}
        className="mt-4 inline-flex min-h-[34px] items-center rounded-[5px] bg-ink px-3 font-mono text-[11px] uppercase tracking-[0.06em] text-white"
      >
        Confirm table
      </motion.div>
    </div>
  );
}

/** Step 3: a quotation is matched against its PDF, word by word. */
export function DraftVisual({ active }: { active: boolean }) {
  const words = "The journal publishes original research articles that report novel findings in cell biology.".split(" ");
  const step = useStep(words.length + 4, 220, active);
  const matched = Math.min(step, words.length);

  return (
    <div className="absolute inset-6 rounded-[6px] border border-[color:var(--hairline-strong)] bg-white p-5">
      <p className="font-mono text-[11px] uppercase tracking-[0.08em] text-ink-faint">About page · Cells (PDF)</p>
      <p className="mt-4 text-[15px] leading-relaxed text-ink">
        “
        {words.map((word, index) => (
          <span key={index} className={`transition-colors duration-200 ${index < matched ? "bg-brand-100 text-ink" : "text-ink-faint"}`}>
            {word}
            {index < words.length - 1 ? " " : ""}
          </span>
        ))}
        ”
      </p>
      <motion.span
        animate={{ opacity: matched === words.length ? 1 : 0, y: matched === words.length ? 0 : 4 }}
        className="badge mt-4 bg-emerald-50 text-emerald-800"
      >
        Verified in PDF
      </motion.span>
    </div>
  );
}

/** Step 4: pages stack up as the letter is assembled. */
export function AssembleVisual({ active }: { active: boolean }) {
  const step = useStep(8, 450, active);
  const pages = Math.min(step, 6);

  return (
    <div className="absolute inset-6 flex items-center justify-center">
      <div className="relative h-[230px] w-[170px]">
        {Array.from({ length: 6 }, (_, index) => (
          <motion.div
            key={index}
            initial={false}
            animate={{ opacity: index < pages ? 1 : 0, x: index * 9, y: -index * 9 }}
            transition={{ duration: 0.35, ease }}
            className="absolute inset-0 rounded-[4px] border border-[color:var(--hairline-strong)] bg-white p-3"
          >
            <div className="h-1.5 w-2/3 rounded bg-[#0e3692]/50" />
            <div className="mt-2 space-y-1">
              {Array.from({ length: 9 }, (_, line) => (
                <div key={line} className="h-1 rounded bg-stone-200" style={{ width: `${70 + ((line * 13 + index * 7) % 30)}%` }} />
              ))}
            </div>
            <span className="absolute bottom-2 right-2 font-mono text-[9px] text-ink-faint">{index + 1}</span>
          </motion.div>
        ))}
      </div>
      <div className="ml-14 hidden font-mono text-[12px] uppercase tracking-[0.08em] text-ink-soft sm:block">
        <p>Sections · numbered</p>
        <p className="mt-2">Tables · numbered</p>
        <p className="mt-2">Exhibits · in citation order</p>
        <p className="mt-4 text-ink">Export · PDF / DOCX</p>
      </div>
    </div>
  );
}

/** Feature: a reasoning paragraph is drafted, then checked against the record. */
export function ReasoningVisual() {
  const step = useStep(4, 1500);
  const checks = ["No facts outside your record", "No numbers outside your record", "No quotations added"];

  return (
    <div className="absolute inset-5 rounded-[6px] border border-[color:var(--hairline-strong)] bg-white p-4">
      <p className="font-mono text-[10.5px] uppercase tracking-[0.08em] text-ink-faint">Reasoning paragraph · Claude</p>
      <p className="mt-2 text-[13px] leading-relaxed text-ink-soft">
        Researchers on three continents have built on my findings and adopted my method in their own work, which shows the major significance of my
        contributions to the field.
      </p>
      <ul className="mt-3 space-y-1.5">
        {checks.map((check, index) => (
          <motion.li
            key={check}
            animate={{ opacity: index < step ? 1 : 0.25 }}
            className="flex items-center gap-2 font-mono text-[11px] uppercase tracking-[0.06em] text-ink-soft"
          >
            <span className={`h-1.5 w-1.5 rounded-full ${index < step ? "bg-brand-600" : "bg-stone-300"}`} />
            {check}
          </motion.li>
        ))}
      </ul>
    </div>
  );
}

/** Feature: the citation metrics fill in from public sources. */
export function MetricsVisual() {
  const step = useStep(5, 1100);
  const rows = [
    ["RCR (NIH iCite)", "2.84"],
    ["Influential citations", "37"],
    ["Citing countries (OpenAlex)", "53"],
    ["Scimago rank", "Q1 · top 3.1%"],
  ];

  return (
    <div className="absolute inset-5 rounded-[6px] border border-[color:var(--hairline-strong)] bg-white p-4">
      <p className="font-mono text-[10.5px] uppercase tracking-[0.08em] text-ink-faint">Pub No. 4 · PMID 38211874</p>
      <ul className="mt-2 divide-y divide-[color:var(--hairline)]">
        {rows.map(([label, value], index) => (
          <li key={label} className="flex items-center justify-between py-2 text-[13px]">
            <span className="text-ink-soft">{label}</span>
            <motion.span animate={{ opacity: index < step ? 1 : 0 }} className="font-mono text-ink">
              {value}
            </motion.span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Feature: the "Grow your letter" checklist fills as parts are added. */
export function GrowVisual() {
  const step = useStep(6, 1000);
  const parts = ["Manuscript reviews", "Publications table", "Journals: original work", "Citation history", "Relative Citation Ratio"];
  const included = Math.min(step, parts.length);

  return (
    <div className="absolute inset-5 rounded-[6px] border border-[color:var(--hairline-strong)] bg-white p-4">
      <div className="flex items-baseline justify-between">
        <p className="font-mono text-[10.5px] uppercase tracking-[0.08em] text-ink-faint">Grow your letter</p>
        <p className="font-mono text-[11px] text-ink">~{8 + included * 6} pages</p>
      </div>
      <div className="mt-2 h-1 overflow-hidden rounded bg-stone-200">
        <motion.div className="h-full bg-brand-600" animate={{ width: `${(included / parts.length) * 100}%` }} transition={{ duration: 0.4 }} />
      </div>
      <ul className="mt-3 space-y-1.5">
        {parts.map((part, index) => (
          <li key={part} className="flex items-center justify-between text-[12.5px]">
            <span className="text-ink-soft">{part}</span>
            <span className={`badge ${index < included ? "bg-emerald-50 text-emerald-800" : "bg-stone-100 text-ink-faint"}`}>
              {index < included ? "In the letter" : "Not started"}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}
