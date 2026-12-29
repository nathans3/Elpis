"use client";

import { useEffect, useId, useRef, useState } from "react";

/**
 * A small grey ⓘ that explains what the user is looking at and what it needs.
 * Opens on hover or keyboard focus; a tap toggles it (touch screens).
 */
export function InfoTip({ text, label = "What is this?" }: { text: string; label?: string }) {
  const [open, setOpen] = useState(false);
  const [pinned, setPinned] = useState(false);
  const id = useId();
  const ref = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    if (!pinned) {
      return;
    }

    const close = (event: MouseEvent | KeyboardEvent) => {
      if (event instanceof KeyboardEvent ? event.key === "Escape" : !ref.current?.contains(event.target as Node)) {
        setPinned(false);
        setOpen(false);
      }
    };

    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", close);

    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("keydown", close);
    };
  }, [pinned]);

  return (
    <span
      ref={ref}
      className="relative inline-flex align-middle"
      onMouseEnter={() => setOpen(true)}
      onMouseLeave={() => !pinned && setOpen(false)}
    >
      <button
        type="button"
        aria-label={label}
        aria-describedby={open ? id : undefined}
        className="inline-flex h-4 w-4 items-center justify-center rounded-full border border-stone-300 text-[11px] font-medium leading-none text-ink-faint transition hover:border-stone-400 hover:text-ink-soft focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-300"
        onFocus={() => setOpen(true)}
        onBlur={() => !pinned && setOpen(false)}
        onClick={(event) => {
          event.preventDefault();
          event.stopPropagation();
          setPinned((value) => !value);
          setOpen((value) => !pinned || !value);
        }}
      >
        i
      </button>
      {open ? (
        <span
          id={id}
          role="tooltip"
          className="absolute left-1/2 top-full z-30 mt-1.5 w-64 -translate-x-1/2 rounded-lg border border-stone-200 bg-white p-2.5 text-left text-xs font-normal leading-relaxed text-ink-soft shadow-lg"
        >
          {text}
        </span>
      ) : null}
    </span>
  );
}
