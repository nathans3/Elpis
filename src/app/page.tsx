"use client";

import Link from "next/link";
import { Brand } from "@/components/Brand";
import { startHref, startLabel } from "@/lib/demo/enabled";
import { Enter } from "@/components/motion";
import { HeroProduct } from "@/components/landing/HeroProduct";
import { ScrollStory } from "@/components/landing/ScrollStory";
import { AssembleVisual, CheckVisual, GrowVisual, MetricsVisual, PmidVisual, ReasoningVisual } from "@/components/landing/visuals";

/*
 * Landing page: an open, white page. The hero shows how a petition is built
 * (an exploded stack of its layers with Elpis on top); "How it works" is
 * told by scrolling through those layers; then three steps, what makes the
 * letter strong, and one call to action.
 */

const CRITERIA = ["Judging", "Authorship", "Original contributions", "Major significance", "Sustained acclaim", "Top of the field"];

const STEPS = [
  { title: "Paste your PMIDs", body: "Elpis reads each paper from PubMed and asks you only for what it could not confirm.", Visual: PmidVisual },
  { title: "Read through each table", body: "Confirm every table before moving on. A later change asks you to confirm again.", Visual: CheckVisual },
  { title: "Export the letter", body: "Download the numbered letter as PDF or Word, with its exhibit bundle.", Visual: AssembleVisual },
];

const FEATURES = [
  {
    title: "Reasoning that stays grounded",
    body: "Claude drafts the why-this-matters paragraphs from your facts only. Every draft is checked before you accept it.",
    Visual: ReasoningVisual,
  },
  {
    title: "Metrics read for you",
    body: "Citation ratios, influential citations, citing countries and journal ranks, filled in from public sources.",
    Visual: MetricsVisual,
  },
  {
    title: "Always know what is missing",
    body: "Every part of the petition, what is already in the letter, and what each missing part needs.",
    Visual: GrowVisual,
  },
];

function Arrow() {
  return (
    <svg viewBox="0 0 12 12" className="h-3 w-3" aria-hidden>
      <path d="M4 2l4 4-4 4" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function Eyebrow({ children }: { children: React.ReactNode }) {
  return <p className="font-mono text-[12px] uppercase tracking-[0.1em] text-ink-faint">{children}</p>;
}

/** A soft frame for the small product drawings. */
function Stage({ children, className = "" }: { children: React.ReactNode; className?: string }) {
  return <div className={`relative overflow-hidden rounded-[14px] bg-[#f3f4f1] ${className}`}>{children}</div>;
}

export default function LandingPage() {
  return (
    <div className="min-h-screen bg-white text-ink">
      <header className="sticky top-0 z-40 bg-white/85 backdrop-blur-md">
        <div className="mx-auto flex h-16 max-w-[1200px] items-center justify-between px-6 lg:px-10">
          <Brand />
          <nav className="hidden items-center gap-9 text-[15px] text-ink-soft md:flex">
            <a href="#how" className="transition-colors hover:text-ink">
              How it works
            </a>
            <a href="#steps" className="transition-colors hover:text-ink">
              Steps
            </a>
            <a href="#features" className="transition-colors hover:text-ink">
              Features
            </a>
          </nav>
          <div className="flex items-center gap-2">
            <Link href="/login" className="hidden px-3 text-[15px] text-ink-soft transition-colors hover:text-ink sm:inline">
              Sign in
            </Link>
            <Link href={startHref} className="btn-primary min-h-[40px] px-4">
              {startLabel} <Arrow />
            </Link>
          </div>
        </div>
      </header>

      <main>
        {/* Hero */}
        <section className="relative overflow-hidden">
          <div className="relative mx-auto grid min-h-[calc(100svh-64px)] max-w-[1200px] items-center gap-6 px-6 py-12 lg:grid-cols-[1fr_1fr] lg:px-10">
            <Enter className="min-w-0">
              <p className="inline-flex items-center gap-2 rounded-full border border-[color:var(--hairline)] bg-white px-3 py-1 text-[13px] text-ink-soft">
                <span className="h-1.5 w-1.5 rounded-full bg-[#1f5f4d]" />
                For researchers filing an EB‑1A green card petition
              </p>
              <h1 className="mt-6 font-serif text-[46px] leading-[0.98] sm:text-[68px]">Build your EB‑1A petition from your research.</h1>
              <p className="mt-6 max-w-[30rem] text-[18px] leading-relaxed text-ink-soft">
                Elpis turns your publications, reviews and documents into a complete petition letter: every criterion argued, every quotation
                checked, every exhibit numbered.
              </p>
              <div className="mt-9 flex flex-wrap items-center gap-3">
                <Link href={startHref} className="btn-primary">
                  {startLabel} <Arrow />
                </Link>
                <a href="#how" className="btn-secondary">
                  See how it works
                </a>
              </div>
            </Enter>
            <Enter delay={0.15} className="flex min-w-0 justify-center lg:justify-end">
              <HeroProduct />
            </Enter>
          </div>
          <div className="relative mx-auto max-w-[1200px] px-6 pb-16 lg:px-10">
            <p className="text-[13px] text-ink-faint">Built around the EB‑1A criteria</p>
            <div className="mt-3 flex flex-wrap gap-2">
              {CRITERIA.map((name) => (
                <span key={name} className="rounded-full bg-[#f3f4f1] px-3.5 py-1.5 text-[14px] text-ink-soft">
                  {name}
                </span>
              ))}
            </div>
          </div>
        </section>

        {/* How it works, told by scrolling */}
        <section id="how" className="scroll-mt-16 bg-[#fafaf8]">
          <ScrollStory />
        </section>

        {/* Three steps */}
        <section id="steps" className="scroll-mt-16">
          <div className="mx-auto max-w-[1200px] px-6 py-28 lg:px-10">
            <Eyebrow>Get started</Eyebrow>
            <h2 className="mt-3 max-w-[40rem] font-serif text-[40px] leading-[1.02] sm:text-[52px]">Three steps to a finished letter.</h2>
            <div className="mt-14 grid gap-10 md:grid-cols-3 md:gap-6">
              {STEPS.map(({ title, body, Visual }, index) => (
                <div key={title}>
                  <Stage className="h-[372px]">
                    <Visual active />
                  </Stage>
                  <div className="mt-6 flex items-baseline gap-3">
                    <span className="font-mono text-[13px] text-ink-faint">0{index + 1}</span>
                    <h3 className="text-[21px] font-medium tracking-[-0.01em]">{title}</h3>
                  </div>
                  <p className="mt-2 pl-8 text-[16px] leading-relaxed text-ink-soft">{body}</p>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* What makes the letter strong */}
        <section id="features" className="scroll-mt-16 bg-[#fafaf8]">
          <div className="mx-auto max-w-[1200px] px-6 py-28 lg:px-10">
            <div className="grid gap-6 lg:grid-cols-[1fr_1fr] lg:items-end">
              <div>
                <Eyebrow>Why it holds up</Eyebrow>
                <h2 className="mt-3 font-serif text-[40px] leading-[1.02] sm:text-[52px]">A strong petition takes more than a template.</h2>
              </div>
              <p className="max-w-[30rem] text-[18px] leading-relaxed text-ink-soft lg:justify-self-end">
                Elpis finds the evidence each criterion needs, checks it, and shows you exactly what the letter is still missing.
              </p>
            </div>
            <div className="mt-14 grid gap-6 md:grid-cols-3">
              {FEATURES.map(({ title, body, Visual }) => (
                <div key={title} className="rounded-[18px] bg-white p-3 shadow-[0_1px_0_rgba(20,20,20,0.04),0_18px_40px_-28px_rgba(20,40,32,0.35)]">
                  <Stage className="h-[260px]">
                    <Visual />
                  </Stage>
                  <div className="px-3 pb-4 pt-5">
                    <h3 className="text-[19px] font-medium tracking-[-0.01em]">{title}</h3>
                    <p className="mt-2 text-[15px] leading-relaxed text-ink-soft">{body}</p>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* Call to action */}
        <section className="px-6 py-24 lg:px-10">
          <div className="mx-auto max-w-[1200px] rounded-[24px] bg-[linear-gradient(120deg,#9ccab4,#d9ecd9_45%,#fde68a)] p-[1.5px]">
            <div className="grid gap-10 rounded-[23px] bg-white px-8 py-14 sm:px-14 lg:grid-cols-[1.2fr_1fr] lg:items-center">
              <h2 className="font-serif text-[38px] leading-[1.02] sm:text-[48px]">Start your petition from the papers you have already published.</h2>
              <div className="lg:justify-self-end">
                <ul className="space-y-2 text-[16px] text-ink-soft">
                  <li>· Every criterion drafted from your record</li>
                  <li>· Quotations checked against their PDFs</li>
                  <li>· PDF and Word export with numbered exhibits</li>
                </ul>
                <div className="mt-8 flex flex-wrap gap-3">
                  <Link href={startHref} className="btn-primary">
                    {startLabel} <Arrow />
                  </Link>
                  <Link href="/login" className="btn-secondary">
                    Sign in
                  </Link>
                </div>
              </div>
            </div>
          </div>
        </section>
      </main>

      <footer className="mx-auto flex max-w-[1200px] flex-col gap-4 px-6 pb-10 text-[14px] text-ink-faint sm:flex-row sm:items-center sm:justify-between lg:px-10">
        <Brand />
        <span>© 2026 Elpis · Not legal advice. Check every page before you file.</span>
      </footer>
    </div>
  );
}
