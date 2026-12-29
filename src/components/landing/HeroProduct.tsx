"use client";

import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { useStep } from "./visuals";

/*
 * Hero visual: Elpis at work on a petition. The sections on the left tick
 * over to "done" while the letter on the right gains its exhibit numbers;
 * two small cards float beside the window (a quote verified against its PDF,
 * and the export). Fictional sample data; at rest under reduced motion.
 */

const SECTIONS = ["Judging", "Authorship", "Original contributions", "Major significance", "Sustained acclaim", "Top of the field"];

const LINES = [
  "I published a paper in Cells, whose editorial policy states that it publishes only original research",
  "News outlets covering my publication highlighted the novelty of my findings",
  "Researchers on three continents built on my method in their own studies",
];

const ease = [0.22, 1, 0.36, 1] as const;

export function HeroProduct() {
  const reduce = useReducedMotion();
  const step = useStep(6, 1500);
  const done = Math.min(step + 2, SECTIONS.length);
  const placed = Math.min(step, LINES.length);
  const float = (delay: number) =>
    reduce ? {} : { animate: { y: [0, -6, 0] }, transition: { duration: 5, repeat: Infinity, ease: "easeInOut" as const, delay } };

  return (
    <div className="relative w-full max-w-[560px] px-4 py-10 sm:px-8">
      {/* The app window */}
      <div className="overflow-hidden rounded-[16px] border border-[color:var(--hairline)] bg-white shadow-[0_30px_60px_-30px_rgba(20,40,32,0.35)]">
        <div className="flex items-center gap-1.5 border-b border-[color:var(--hairline)] px-4 py-3">
          <span className="h-2.5 w-2.5 rounded-full bg-[#e5e5e1]" />
          <span className="h-2.5 w-2.5 rounded-full bg-[#e5e5e1]" />
          <span className="h-2.5 w-2.5 rounded-full bg-[#e5e5e1]" />
          <span className="ml-3 truncate text-[12.5px] text-ink-faint">Petition · Dr. Avery Lindqvist (sample)</span>
        </div>
        <div className="grid grid-cols-[150px_1fr] sm:grid-cols-[170px_1fr]">
          <aside className="border-r border-[color:var(--hairline)] bg-[#fafaf8] p-3">
            <p className="px-2 font-mono text-[10.5px] uppercase tracking-[0.1em] text-ink-faint">Sections</p>
            <ul className="mt-2 space-y-0.5">
              {SECTIONS.map((name, index) => {
                const isDone = index < done;
                const isCurrent = index === done;

                return (
                  <li
                    key={name}
                    className={`flex items-center gap-2 rounded-[6px] px-2 py-1.5 text-[12.5px] ${isCurrent ? "bg-white text-ink shadow-[0_1px_0_rgba(20,20,20,0.04)] ring-1 ring-[color:var(--hairline)]" : "text-ink-soft"}`}
                  >
                    <motion.span
                      initial={false}
                      animate={{ backgroundColor: isDone ? "#1f5f4d" : isCurrent ? "#f2c94c" : "#dcdcd7" }}
                      transition={{ duration: 0.35 }}
                      className="flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded-full text-[8px] text-white"
                    >
                      {isDone ? "✓" : ""}
                    </motion.span>
                    <span className="truncate">{name}</span>
                  </li>
                );
              })}
            </ul>
          </aside>
          <div className="min-w-0 px-5 py-5 font-letter text-[12.5px] leading-[1.5] text-[#2c2e35]">
            <p className="font-bold text-[#0e3692]">(IV) Original scientific contributions of major significance</p>
            <p className="mt-1 font-bold italic">(IV.A) The journals where I published accept only original work</p>
            <div className="mt-3 space-y-2.5">
              {LINES.map((line, index) => (
                <p key={line}>
                  {line}{" "}
                  <AnimatePresence mode="wait">
                    {index < placed ? (
                      <motion.span
                        key="ex"
                        initial={{ opacity: 0, backgroundColor: "rgba(52,211,153,0.5)" }}
                        animate={{ opacity: 1, backgroundColor: "rgba(52,211,153,0)" }}
                        transition={{ duration: 0.9, ease }}
                        className="rounded-[2px] text-[#1a56db]"
                      >
                        [Exhibit {14 + index}]
                      </motion.span>
                    ) : (
                      <motion.span key="gap" className="inline-block h-2.5 w-14 translate-y-0.5 rounded-[2px] bg-stone-100" />
                    )}
                  </AnimatePresence>
                  .
                </p>
              ))}
            </div>
            <table className="mt-4 w-full border-collapse text-[11px]">
              <thead>
                <tr className="bg-[#001f5f] text-white">
                  <th className="px-2 py-1 text-left font-bold">Journal</th>
                  <th className="px-2 py-1 text-left font-bold">Evidence</th>
                </tr>
              </thead>
              <tbody>
                {["Cells", "Autophagy", "Scientific Reports"].map((journal, index) => (
                  <tr key={journal} className={index % 2 ? "bg-[#e2e2e3]" : ""}>
                    <td className="px-2 py-1 italic">{journal}</td>
                    <td className="px-2 py-1 text-[#1a56db]">Exhibit {20 + index}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {/* Floating cards */}
      <motion.div
        {...float(0)}
        className="absolute -left-10 -top-6 hidden w-[230px] rounded-[12px] border border-[color:var(--hairline)] bg-white p-3 shadow-[0_18px_40px_-24px_rgba(20,40,32,0.45)] sm:block"
      >
        <p className="font-mono text-[10px] uppercase tracking-[0.1em] text-ink-faint">About page · Cells</p>
        <p className="mt-1.5 text-[12.5px] leading-snug text-ink">“…publishes original research articles that report novel findings…”</p>
        <span className="badge mt-2 bg-emerald-50 text-emerald-800">✓ Verified in PDF</span>
      </motion.div>
      <motion.div
        {...float(1.2)}
        className="absolute -bottom-2 right-0 hidden items-center gap-3 rounded-[12px] border border-[color:var(--hairline)] bg-white px-4 py-3 shadow-[0_18px_40px_-24px_rgba(20,40,32,0.45)] sm:flex"
      >
        <span className="flex h-9 w-9 items-center justify-center rounded-[8px] bg-[#f3f4f1] font-mono text-[10px] text-ink-soft">PDF</span>
        <div>
          <p className="text-[13px] font-medium text-ink">Letter ready to export</p>
          <p className="text-[12px] text-ink-faint">39 pages · PDF and Word</p>
        </div>
      </motion.div>
    </div>
  );
}
