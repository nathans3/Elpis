// Elpis = hope, the one thing left in Pandora's jar: a jar built from stacked
// evidence rows, with a star of hope rising out of it.
const ROWS = [
  { y: 18, x1: 17, x2: 23 },
  { y: 21.75, x1: 14, x2: 26 },
  { y: 25.5, x1: 12.5, x2: 27.5 },
  { y: 29.25, x1: 14, x2: 26 },
  { y: 33, x1: 16.5, x2: 23.5 },
];

const STAR_PATH =
  "M20 4.5C20.7 8 21.3 8.6 24.8 9.3C21.3 10 20.7 10.6 20 14.1C19.3 10.6 18.7 10 15.2 9.3C18.7 8.6 19.3 8 20 4.5Z";

export function LogoMark({ className = "h-8 w-8" }: { className?: string }) {
  // Flat mark: an ink tile, white evidence rows, the star of hope above.
  return (
    <svg viewBox="0 0 40 40" className={className} role="img" aria-label="Elpis logo">
      <rect width="40" height="40" rx="7" fill="#141414" />
      {ROWS.map((r) => (
        <line key={r.y} x1={r.x1} x2={r.x2} y1={r.y} y2={r.y} stroke="#fff" strokeWidth="2.1" strokeLinecap="round" />
      ))}
      <path d={STAR_PATH} fill="#7bbba6" />
    </svg>
  );
}
