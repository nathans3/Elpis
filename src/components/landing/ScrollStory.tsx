"use client";

import { useRef, useState } from "react";
import { motion, useMotionValueEvent, useScroll } from "framer-motion";
import { LAYERS, PetitionStack, stackGeometry } from "./PetitionStack";

/*
 * "How it works", told by scrolling: the section stays pinned while the
 * petition's layers spread apart and light up one at a time, each with a
 * callout saying what Elpis does at that layer. On small screens it is a
 * plain list beside a smaller stack.
 */

const STORY = [
  {
    title: "Your record",
    lead: "Everything starts from what you have already done.",
    body: "Paste your PMIDs and add your presentations, manuscript reviews and documents. Elpis reads each paper from PubMed: title, journal, co-authors, funding.",
  },
  {
    title: "Verified evidence",
    lead: "Every fact is checked before it is used.",
    body: "Quotations are matched word for word against their PDFs. Citation ratios, citing countries and journal ranks are read from iCite, Semantic Scholar, OpenAlex and Scimago.",
  },
  {
    title: "The criteria",
    lead: "Each criterion argued from your evidence.",
    body: "Judging, authorship, original contributions of major significance, sustained acclaim and top of the field, each drafted in the structure an attorney-prepared letter uses.",
  },
  {
    title: "The petition letter",
    lead: "One letter, numbered and ready to file.",
    body: "Sections, tables, figures and exhibits are numbered in the order the letter cites them, and the letter exports to PDF and Word with its exhibit bundle.",
  },
];

const SIZE = 250;

function Callout({ index, active, side }: { index: number; active: number; side: "left" | "right" }) {
  const item = STORY[index]!;
  const shown = active >= index;
  const current = active === index || active === 4;

  return (
    <motion.div
      initial={false}
      animate={{ opacity: shown ? (current ? 1 : 0.45) : 0, x: shown ? 0 : side === "left" ? -12 : 12 }}
      transition={{ duration: 0.45, ease: [0.22, 1, 0.36, 1] }}
      className={`absolute w-[330px] -translate-y-1/2 ${side === "left" ? "right-[calc(100%+56px)]" : "left-[calc(100%+56px)]"}`}
    >
      <div className="rounded-[14px] border border-[color:var(--hairline)] bg-white/90 px-5 py-4 shadow-[0_12px_32px_-18px_rgba(20,40,32,0.25)] backdrop-blur">
        <div className="flex items-center justify-between gap-3">
          <span className="rounded-[5px] bg-ink px-2 py-0.5 font-mono text-[11px] uppercase tracking-[0.08em] text-white">{LAYERS[index]!.tag}</span>
          <span className="text-[15px] font-medium text-ink">{item.title}</span>
        </div>
        <p className="mt-3 text-[15px] font-medium text-ink">{item.lead}</p>
        {/* Only the layer being told opens fully; the others stay compact. */}
        <motion.div
          initial={false}
          animate={{ height: active === index ? "auto" : 0, opacity: active === index ? 1 : 0 }}
          transition={{ duration: 0.35, ease: [0.22, 1, 0.36, 1] }}
          className="overflow-hidden"
        >
          <p className="pt-1.5 text-[14px] leading-relaxed text-ink-soft">{item.body}</p>
        </motion.div>
      </div>
      {/* The leader line to the layer. */}
      <span
        className={`absolute top-1/2 h-px w-[52px] bg-[#1f5f4d]/40 ${side === "left" ? "left-full" : "right-full"}`}
      >
        <span className={`absolute -top-[3px] h-[7px] w-[7px] rounded-full bg-[#1f5f4d] ${side === "left" ? "right-0" : "left-0"}`} />
      </span>
    </motion.div>
  );
}

export function ScrollStory() {
  const ref = useRef<HTMLDivElement>(null);
  const { scrollYProgress } = useScroll({ target: ref, offset: ["start start", "end end"] });
  const [progress, setProgress] = useState(0);

  useMotionValueEvent(scrollYProgress, "change", setProgress);

  // 0-0.15 the layers spread apart; then one layer per quarter; the end shows all.
  const gap = 50 + Math.min(progress / 0.15, 1) * 44;
  const active = progress < 0.12 ? -1 : Math.min(Math.floor(((progress - 0.12) / 0.8) * 5), 4);
  const { height, centerY } = stackGeometry(SIZE, gap);

  return (
    <>
      {/* Wide screens: pinned and told by scrolling. */}
      <div ref={ref} className="relative hidden h-[420vh] lg:block">
        <div className="sticky top-0 flex h-screen flex-col overflow-hidden">
          <div className="mx-auto w-full max-w-[1200px] px-10 pt-20">
            <p className="font-mono text-[12px] uppercase tracking-[0.1em] text-ink-faint">How it works</p>
            <h2 className="mt-2 font-serif text-[44px] leading-[1.02] text-ink">How a petition is built</h2>
          </div>
          <div className="relative flex flex-1 items-center justify-center pb-4">
            <div className="relative" style={{ height }}>
              <PetitionStack size={SIZE} gap={gap} active={active < 0 ? null : active} float={false} />
              {[0, 1, 2, 3].map((index) => (
                <div key={index} className="absolute inset-x-0" style={{ top: centerY(index) }}>
                  <Callout index={index} active={active} side={index % 2 === 0 ? "left" : "right"} />
                </div>
              ))}
            </div>
          </div>
          <div className="mx-auto mb-6 flex items-center gap-2" aria-hidden>
            {[0, 1, 2, 3].map((index) => (
              <span key={index} className={`h-1 rounded-full transition-all duration-300 ${active >= index ? "w-8 bg-ink" : "w-4 bg-ink/15"}`} />
            ))}
          </div>
        </div>
      </div>

      {/* Small screens: the same story as a list. */}
      <div className="px-6 py-20 lg:hidden">
        <p className="font-mono text-[12px] uppercase tracking-[0.1em] text-ink-faint">How it works</p>
        <h2 className="mt-3 font-serif text-[36px] leading-[1.05] text-ink">How a petition is built</h2>
        <div className="mt-10 flex justify-center">
          <PetitionStack size={210} gap={74} float={false} />
        </div>
        <ol className="mt-6 space-y-4">
          {STORY.map((item, index) => (
            <li key={item.title} className="rounded-[14px] border border-[color:var(--hairline)] bg-white p-5">
              <span className="rounded-[5px] bg-ink px-2 py-0.5 font-mono text-[11px] uppercase tracking-[0.08em] text-white">{LAYERS[index]!.tag}</span>
              <p className="mt-3 text-[17px] font-medium text-ink">{item.lead}</p>
              <p className="mt-1.5 text-[15px] leading-relaxed text-ink-soft">{item.body}</p>
            </li>
          ))}
        </ol>
      </div>
    </>
  );
}
