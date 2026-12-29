"use client";

import { motion, useReducedMotion } from "framer-motion";

export const spring = { type: "spring", stiffness: 400, damping: 30 } as const;
export const softSpring = { type: "spring", stiffness: 160, damping: 22 } as const;

/**
 * Motion rules: a page's hero enters once on load (`Enter`); nothing else
 * fades in, on load or on scroll. Hover and press feedback lives in CSS
 * (buttons step 1px, linked cards lift 2px).
 *
 * Stagger, FadeUp and Reveal are kept as plain wrappers so older markup
 * renders at rest.
 */

export function Stagger({ children, className }: { children: React.ReactNode; className?: string }) {
  return <div className={className}>{children}</div>;
}

export function FadeUp({ children, className }: { children: React.ReactNode; className?: string }) {
  return <div className={className}>{children}</div>;
}

export function Reveal({ children, className }: { children: React.ReactNode; className?: string; delay?: number }) {
  return <div className={className}>{children}</div>;
}

/** The hero's one entrance on load: a short rise and fade, at rest under reduced motion. */
export function Enter({ children, className, delay = 0 }: { children: React.ReactNode; className?: string; delay?: number }) {
  const reduce = useReducedMotion();

  return (
    <motion.div
      className={className}
      initial={reduce ? false : { opacity: 0, y: 16 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.6, ease: [0.22, 1, 0.36, 1], delay }}
    >
      {children}
    </motion.div>
  );
}
