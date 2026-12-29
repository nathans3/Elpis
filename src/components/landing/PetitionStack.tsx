"use client";

import { motion, useReducedMotion } from "framer-motion";
import { LogoMark } from "@/components/Logo";

/*
 * How an EB-1A petition is built, drawn as an exploded isometric stack:
 *   0  Your record   – publications, reviews, presentations, documents
 *   1  Evidence      – quotations verified against PDFs, citation metrics
 *   2  Criteria      – each regulatory criterion argued from that evidence
 *   3  The letter    – sections, tables and exhibits numbered
 *   4  Elpis         – the tile on top
 * Dots travel up the connectors: each layer feeds the one above it.
 */

export const LAYERS = [
  { key: "record", title: "Your record", tag: "Layer 1" },
  { key: "evidence", title: "Verified evidence", tag: "Layer 2" },
  { key: "criteria", title: "The criteria", tag: "Layer 3" },
  { key: "letter", title: "The petition letter", tag: "Layer 4" },
] as const;

const ISO = "rotateX(58deg) rotateZ(-45deg)";

/** Screen geometry of the stack, shared with callouts placed beside it. */
export function stackGeometry(size: number, gap: number) {
  const diamondHeight = size * 1.414 * Math.cos((58 * Math.PI) / 180);
  const height = diamondHeight + gap * 4 + 24;
  const width = size * 1.414 + 8;
  const centerY = (index: number) => height - diamondHeight / 2 - 12 - index * gap;

  return { width, height, centerY };
}

function Slab({
  size,
  children,
  tone = "white",
  dim,
}: {
  size: number;
  children: React.ReactNode;
  tone?: "white" | "ink" | "mint";
  dim: boolean;
}) {
  const face = tone === "ink" ? "bg-[#141414] border-black" : tone === "mint" ? "bg-[#f1f8f4] border-[#cfe5da]" : "bg-white border-[#e4e4e0]";
  const edge = tone === "ink" ? "bg-black" : tone === "mint" ? "bg-[#c4ddd0]" : "bg-[#dcdcd7]";

  return (
    <div
      className="relative transition-opacity duration-500"
      style={{ width: size, height: size, opacity: dim ? 0.28 : 1, transformStyle: "preserve-3d", transform: ISO }}
    >
      {/* Thickness: the same face, a step down and darker. */}
      <div className={`absolute inset-0 rounded-[18px] ${edge}`} style={{ transform: "translateZ(-9px)" }} />
      <div className={`absolute inset-0 overflow-hidden rounded-[18px] border ${face}`}>{children}</div>
    </div>
  );
}

function RecordFace() {
  return (
    <div className="flex h-full flex-col gap-3 p-6">
      <p className="font-mono text-[11px] uppercase tracking-[0.1em] text-ink-faint">Your record</p>
      {["PMID 32051327", "PMID 33087458", "Review · Cells", "Poster · Keystone", "CV · degree"].map((row, index) => (
        <div key={row} className="flex items-center gap-3">
          <span className={`h-7 w-6 rounded-[4px] border ${index < 2 ? "border-[#b9d7c9] bg-[#e9f4ee]" : "border-[#e0e0dc] bg-[#f6f6f3]"}`} />
          <div className="flex-1 space-y-1.5">
            <div className="h-1.5 w-4/5 rounded bg-[#e6e6e2]" />
            <div className="h-1.5 w-2/5 rounded bg-[#eeeeea]" />
          </div>
          <span className="font-mono text-[9px] text-ink-faint">{row}</span>
        </div>
      ))}
    </div>
  );
}

function EvidenceFace() {
  return (
    <div className="flex h-full flex-col gap-3 p-6">
      <p className="font-mono text-[11px] uppercase tracking-[0.1em] text-ink-faint">Evidence</p>
      {[0, 1, 2].map((index) => (
        <div key={index} className="flex items-center gap-3 rounded-[8px] border border-[#e4e4e0] p-2.5">
          <span className="flex h-5 w-5 items-center justify-center rounded-full bg-[#1f5f4d] text-[10px] text-white">✓</span>
          <div className="flex-1 space-y-1.5">
            <div className="h-1.5 w-full rounded bg-[#e6e6e2]" />
            <div className="h-1.5 w-3/5 rounded bg-[#e6e6e2]" />
          </div>
        </div>
      ))}
      <div className="mt-auto flex h-16 items-end gap-2">
        {[38, 62, 48, 80, 56, 92, 70].map((height, index) => (
          <div key={index} className="flex-1 rounded-t-[3px] bg-[#9ccab4]" style={{ height: `${height}%` }} />
        ))}
      </div>
    </div>
  );
}

function CriteriaFace() {
  const lit = new Set([0, 1, 2, 4, 5, 7]);

  return (
    <div className="flex h-full flex-col p-6">
      <p className="font-mono text-[11px] uppercase tracking-[0.1em] text-[#3c6b5b]">Criteria</p>
      <div className="mt-4 grid flex-1 grid-cols-3 gap-2.5">
        {Array.from({ length: 9 }, (_, index) => (
          <div
            key={index}
            className={`rounded-[8px] border ${lit.has(index) ? "border-[#8fc1aa] bg-[#cfe7db]" : "border-[#dbe9e2] bg-white/70"}`}
          />
        ))}
      </div>
    </div>
  );
}

function LetterFace() {
  return (
    <div className="flex h-full flex-col p-6">
      <p className="font-mono text-[11px] uppercase tracking-[0.1em] text-ink-faint">Petition letter</p>
      <div className="mt-4 h-2.5 w-3/4 rounded bg-[#0e3692]/70" />
      <div className="mt-3 space-y-2">
        {[92, 100, 86, 96, 70].map((width, index) => (
          <div key={index} className="flex items-center gap-2">
            <div className="h-1.5 rounded bg-[#e6e6e2]" style={{ width: `${width - 22}%` }} />
            {index % 2 === 0 ? <div className="h-1.5 w-[18%] rounded bg-[#1a56db]/55" /> : null}
          </div>
        ))}
      </div>
      <div className="mt-auto grid grid-cols-4 gap-1.5">
        {Array.from({ length: 8 }, (_, index) => (
          <div key={index} className={`h-3 rounded-[2px] ${index < 4 ? "bg-[#001f5f]/75" : index % 2 ? "bg-[#e2e2e3]" : "bg-white"} border border-[#e4e4e0]`} />
        ))}
      </div>
    </div>
  );
}

const FACES = [RecordFace, EvidenceFace, CriteriaFace, LetterFace];

export function PetitionStack({
  size = 300,
  gap = 86,
  active = null,
  float = true,
}: {
  size?: number;
  gap?: number;
  /** Highlight one layer (0-3) and dim the others; 4 = everything built. */
  active?: number | null;
  float?: boolean;
}) {
  const reduce = useReducedMotion();
  const { width, height, centerY } = stackGeometry(size, gap);
  const bob = (index: number) =>
    float && !reduce
      ? { animate: { y: [0, -5, 0] }, transition: { duration: 5, repeat: Infinity, ease: "easeInOut" as const, delay: index * 0.35 } }
      : {};

  return (
    <div className="relative mx-auto" style={{ width, height }} aria-hidden>
      {/* Connectors with dots travelling up, drawn between consecutive layers. */}
      {[0, 1, 2, 3].map((index) => {
        const top = centerY(index + 1);
        const length = centerY(index) - top;

        return (
          <div
            key={`line-${index}`}
            className="absolute left-1/2 w-px -translate-x-1/2"
            style={{ top, height: length, zIndex: index * 2 + 1, backgroundImage: "linear-gradient(#1f5f4d 40%, transparent 0)", backgroundSize: "1px 6px", opacity: 0.35 }}
          >
            {!reduce ? (
              <motion.span
                className="absolute left-1/2 h-1.5 w-1.5 -translate-x-1/2 rounded-full bg-[#1f5f4d]"
                animate={{ top: [length, 0], opacity: [0, 1, 0] }}
                transition={{ duration: 2.2, repeat: Infinity, ease: "easeInOut", delay: index * 0.55 }}
              />
            ) : null}
          </div>
        );
      })}

      {FACES.map((Face, index) => (
        <motion.div
          key={LAYERS[index]!.key}
          className="absolute left-1/2"
          style={{ top: centerY(index) - size / 2, marginLeft: -size / 2, zIndex: index * 2, filter: "drop-shadow(0 22px 22px rgba(20,40,32,0.10))" }}
          {...bob(index)}
        >
          <Slab size={size} tone={index === 2 ? "mint" : "white"} dim={active !== null && active < 4 && active !== index}>
            <Face />
          </Slab>
        </motion.div>
      ))}

      {/* The Elpis tile on top. */}
      <motion.div
        className="absolute left-1/2"
        style={{ top: centerY(4) - (size * 0.5) / 2, marginLeft: -(size * 0.5) / 2, zIndex: 10, filter: "drop-shadow(0 24px 24px rgba(0,0,0,0.18))" }}
        {...bob(4)}
      >
        <Slab size={size * 0.5} tone="ink" dim={false}>
          <div className="flex h-full items-center justify-center" style={{ transform: "rotateZ(45deg)" }}>
            <LogoMark className="h-[56%] w-[56%]" />
          </div>
        </Slab>
      </motion.div>
    </div>
  );
}
