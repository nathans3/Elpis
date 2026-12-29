import type { ChartSpec } from "@/lib/types";
import { geoNaturalEarth1, geoPath } from "d3-geo";
import { feature } from "topojson-client";
import type { GeometryCollection, Topology } from "topojson-specification";
import type { FeatureCollection, Geometry } from "geojson";
import WORLD from "world-atlas/countries-110m.json";
import { ISO2_TO_NUMERIC } from "./iso-numeric";

/**
 * Charts for generated figures, drawn as plain SVG strings so the same
 * drawing is shown in the browser preview and rasterized for DOCX/PDF.
 * Pure functions: no DOM, no fonts loaded here (the rasterizer supplies
 * Liberation Sans; browsers fall back to Arial/Helvetica, which share its metrics).
 */

export interface ChartSvg {
  svg: string;
  width: number;
  height: number;
}

const FONT = "Liberation Sans, Arial, Helvetica, sans-serif";
const INK = "#1f2937";
const MUTED = "#6b7280";
const GRID = "#e5e7eb";
/** Two series colors and one highlight, readable in grayscale print. */
const SERIES = ["#3b6ea5", "#c98a2b"];
const MINE = "#1d3f66";
const MINE_SECOND = "#8a5a12";
/** Slant of the Nobel chart's name labels. */
const SLANT = (40 * Math.PI) / 180;

export function escapeXml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

/** Rough text width for Liberation Sans / Arial (average glyph ≈ 0.55 em). */
function textWidth(value: string, size: number): number {
  return value.length * size * 0.55;
}

function truncate(value: string, size: number, maxWidth: number): string {
  if (textWidth(value, size) <= maxWidth) {
    return value;
  }

  const keep = Math.max(1, Math.floor(maxWidth / (size * 0.55)) - 1);

  return `${value.slice(0, keep).trimEnd()}…`;
}

function text(
  x: number,
  y: number,
  value: string,
  opts: { size?: number; anchor?: "start" | "middle" | "end"; weight?: "bold"; fill?: string; rotate?: number } = {},
): string {
  const size = opts.size ?? 12;
  const transform = opts.rotate ? ` transform="rotate(${opts.rotate} ${x} ${y})"` : "";

  return `<text x="${round(x)}" y="${round(y)}" font-family="${FONT}" font-size="${size}" fill="${opts.fill ?? INK}" text-anchor="${opts.anchor ?? "start"}"${opts.weight ? ` font-weight="${opts.weight}"` : ""}${transform}>${escapeXml(value)}</text>`;
}

function rect(x: number, y: number, w: number, h: number, fill: string): string {
  return `<rect x="${round(x)}" y="${round(y)}" width="${round(Math.max(0, w))}" height="${round(Math.max(0, h))}" fill="${fill}"/>`;
}

function line(x1: number, y1: number, x2: number, y2: number, stroke = GRID): string {
  return `<line x1="${round(x1)}" y1="${round(y1)}" x2="${round(x2)}" y2="${round(y2)}" stroke="${stroke}" stroke-width="1"/>`;
}

function round(value: number): number {
  return Math.round(value * 10) / 10;
}

/** "Nice" axis maximum and step: 1, 2, 2.5 or 5 × 10^k, about five ticks. */
export function niceScale(max: number, ticks = 5): { max: number; step: number } {
  if (!(max > 0)) {
    return { max: 1, step: 0.2 };
  }

  const raw = max / ticks;
  const power = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * power).find((candidate) => candidate >= raw)!;

  return { max: Math.ceil(max / step - 1e-9) * step, step };
}

function formatTick(value: number, step: number): string {
  const decimals = step >= 1 ? 0 : Math.min(3, Math.ceil(-Math.log10(step)));

  return value.toLocaleString("en-US", { minimumFractionDigits: decimals, maximumFractionDigits: decimals });
}

function wrap(svgBody: string, width: number, height: number): ChartSvg {
  return {
    width,
    height,
    svg: `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}"><rect width="${width}" height="${height}" fill="#ffffff"/>${svgBody}</svg>`,
  };
}

function legend(x: number, y: number, items: { label: string; color: string }[]): string {
  let cursor = x;

  return items
    .map((item) => {
      const out = rect(cursor, y - 10, 12, 12, item.color) + text(cursor + 18, y, item.label, { size: 12 });
      cursor += 18 + textWidth(item.label, 12) + 28;

      return out;
    })
    .join("");
}

// --- Reference style: stacked bar panels (Figures 3 and 5) ------------------------------------

/** Bar colors used by the reference letter's charts. */
const BAR = "#3cb9e8";
const BAR_MINE = "#1b2a6b";
const PANEL_BORDER = "#d7d9dc";
const ARROW = "#1f2a78";

interface PanelSeries {
  title: string;
  values: number[];
}

/**
 * Several vertical bar panels stacked on one shared set of people/papers,
 * the petitioner's bar in navy and every other bar in cyan, names along the
 * bottom (slanted), as in the reference's Figures 3 and 5.
 */
function stackedPanels(series: PanelSeries[], labels: { name: string; sub?: string; mine: boolean }[]): ChartSvg {
  const width = 960;
  const left = 170;
  const right = 30;
  const panelHeight = 190;
  const panelGap = 14;
  const labelSpace = 150;
  const top = 10;
  const height = top + series.length * (panelHeight + panelGap) + labelSpace;
  const plotWidth = width - left - right;
  const slot = plotWidth / Math.max(labels.length, 1);
  const barWidth = Math.min(26, slot * 0.45);
  const parts: string[] = [];

  series.forEach((panel, index) => {
    const y0 = top + index * (panelHeight + panelGap);
    const plotTop = y0 + 14;
    const plotBottom = y0 + panelHeight - 14;
    const plotHeight = plotBottom - plotTop;
    const scale = niceScale(Math.max(...panel.values, 1));
    parts.push(`<rect x="${left}" y="${y0}" width="${plotWidth}" height="${panelHeight}" fill="#ffffff" stroke="${PANEL_BORDER}" stroke-width="1"/>`);
    parts.push(text(left - 24, y0 + panelHeight / 2 + 5, panel.title, { size: 15, anchor: "end", fill: INK }));

    for (let tick = 0; tick <= scale.max + 1e-9; tick += scale.step) {
      const y = plotBottom - (tick / scale.max) * plotHeight;
      parts.push(text(left + 22, y + 4, formatTick(tick, scale.step), { size: 10, anchor: "end", fill: MUTED }));
    }

    panel.values.forEach((value, i) => {
      const h = (value / scale.max) * plotHeight;
      const x = left + 30 + (slot * (plotWidth - 40)) / plotWidth * i + ((slot * (plotWidth - 40)) / plotWidth - barWidth) / 2;
      parts.push(rect(x, plotBottom - h, barWidth, h, labels[i]!.mine ? BAR_MINE : BAR));
    });
  });

  const labelTop = top + series.length * (panelHeight + panelGap) + 8;
  labels.forEach((label, i) => {
    const step = (slot * (plotWidth - 40)) / plotWidth;
    const cx = left + 30 + step * i + step / 2;
    parts.push(
      text(cx, labelTop, truncate(label.name, 12, 185), { size: 12, anchor: "end", rotate: -40, weight: label.mine ? "bold" : undefined, fill: label.mine ? INK : "#2b3a8f" }),
    );

    if (label.sub) {
      // Offset perpendicular to the slanted name so the two lines never overlap.
      parts.push(text(cx + 9, labelTop + 13, truncate(label.sub, 10, 170), { size: 10, anchor: "end", rotate: -40, fill: MUTED }));
    }
  });

  return wrap(parts.join(""), width, height);
}

/** The reference places the petitioner's bar in the middle of the group. */
function mineInMiddle<T extends { mine: boolean }>(items: T[]): T[] {
  const mine = items.filter((item) => item.mine);
  const others = items.filter((item) => !item.mine);
  const middle = Math.floor(others.length / 2);

  return [...others.slice(0, middle), ...mine, ...others.slice(middle)];
}

function nobelChart(input: Extract<ChartSpec, { type: "nobel" }>): ChartSvg {
  const spec = { ...input, bars: mineInMiddle(input.bars) };
  const hasRcr = spec.bars.some((bar) => bar.rcr !== null);
  const series: PanelSeries[] = [
    ...(hasRcr ? [{ title: "RCR", values: spec.bars.map((bar) => bar.rcr ?? 0) }] : []),
    { title: "Total no. of citations", values: spec.bars.map((bar) => bar.citations) },
  ];

  return stackedPanels(series, spec.bars.map((bar) => ({ name: bar.label, mine: bar.mine })));
}

function peersChart(input: Extract<ChartSpec, { type: "peers" }>): ChartSvg {
  const spec = { ...input, people: mineInMiddle(input.people) };

  return stackedPanels(
    [
      { title: "h-index", values: spec.people.map((p) => p.h) },
      { title: "Citations", values: spec.people.map((p) => p.citations) },
      { title: "Publications", values: spec.people.map((p) => p.papers) },
    ],
    spec.people.map((p) => ({ name: p.name, sub: p.affiliation, mine: p.mine })),
  );
}

// --- Sustained activity (Figure 4): one arrow per paper or review above each year ---------

function arrow(x: number, baseY: number, length: number): string {
  const tip = baseY - length;

  return (
    line(x, baseY, x, tip + 8, ARROW).replace('stroke-width="1"', 'stroke-width="2.6"') +
    `<polygon points="${round(x - 5)},${round(tip + 9)} ${round(x + 5)},${round(tip + 9)} ${round(x)},${round(tip)}" fill="${ARROW}"/>`
  );
}

function timelineChart(spec: Extract<ChartSpec, { type: "timeline" }>): ChartSvg {
  const width = 960;
  const rowHeight = 200;
  const height = spec.series.length * rowHeight + 10;
  const parts: string[] = [];

  spec.series.forEach((series, index) => {
    const y0 = index * rowHeight;
    const years = Object.keys(series.counts)
      .filter((year) => (series.counts[year] ?? 0) > 0)
      .sort();
    const chipWidth = Math.min(110, (width - 120) / Math.max(years.length, 1) - 8);
    const total = years.length * (chipWidth + 8) - 8;
    const startX = (width - total) / 2;
    const chipY = y0 + 150;

    parts.push(text(width / 2, y0 + 28, series.label, { size: 19, anchor: "middle", weight: "bold", fill: INK }));
    // The band the year chips sit on.
    parts.push(rect(40, chipY + 6, width - 80, 18, "#a7a9ad"));

    years.forEach((year, i) => {
      const x = startX + i * (chipWidth + 8);
      const count = series.counts[year] ?? 0;
      parts.push(rect(x, chipY - 2, chipWidth, 34, i % 2 === 0 ? ARROW : "#3cb9e8"));
      parts.push(text(x + chipWidth / 2, chipY + 21, year, { size: 15, anchor: "middle", fill: "#ffffff", weight: "bold" }));
      const shown = Math.min(count, 12);
      const spacing = Math.min(9, (chipWidth - 16) / Math.max(shown, 1));
      const arrowsWidth = (shown - 1) * spacing;

      for (let a = 0; a < shown; a += 1) {
        parts.push(arrow(x + chipWidth / 2 - arrowsWidth / 2 + a * spacing, chipY - 8, 58 + (a % 2) * 8));
      }

      if (count > shown) {
        parts.push(text(x + chipWidth / 2, chipY - 80, `${count}`, { size: 12, anchor: "middle", fill: ARROW, weight: "bold" }));
      }
    });
  });


  return wrap(parts.join(""), width, height);
}

/**
 * IV.B2: a world map with every country whose researchers cited the
 * petitioner's work shaded (darker = more citing papers), as in the
 * reference letter's "geographical distribution of the citations" figure.
 */
function worldChart(spec: Extract<ChartSpec, { type: "world" }>): ChartSvg {
  const width = 960;
  const height = 520;
  const top = 10;
  const mapHeight = 450;
  const counts = new Map<string, number>();

  for (const entry of spec.countries) {
    const numeric = ISO2_TO_NUMERIC[entry.code.toUpperCase()];

    if (numeric) counts.set(numeric, (counts.get(numeric) ?? 0) + entry.count);
  }

  const max = Math.max(1, ...counts.values());
  const topology = WORLD as unknown as Topology<{ countries: GeometryCollection }>;
  const countries = feature(topology, topology.objects.countries) as unknown as FeatureCollection<Geometry, { name: string }>;
  const projection = geoNaturalEarth1().fitExtent(
    [
      [10, top],
      [width - 10, top + mapHeight],
    ],
    { type: "Sphere" },
  );
  const path = geoPath(projection);
  const shade = (count: number) => {
    // 4 steps from light to dark blue (prints well in grayscale too).
    const steps = ["#bcd3ea", "#7ea9d4", "#3f78b3", MINE];
    const index = Math.min(steps.length - 1, Math.floor((Math.log(count + 1) / Math.log(max + 1)) * steps.length));

    return steps[Math.max(0, index)]!;
  };
  const parts: string[] = [`<path d="${path({ type: "Sphere" }) ?? ""}" fill="#f7f9fc" stroke="${GRID}"/>`];

  for (const country of countries.features) {
    const id = String(country.id ?? "").padStart(3, "0");
    const count = counts.get(id) ?? 0;
    const d = path(country);

    if (d) parts.push(`<path d="${d}" fill="${count > 0 ? shade(count) : "#e7e9ee"}" stroke="#ffffff" stroke-width="0.5"/>`);
  }

  const shaded = [...counts.values()].filter((count) => count > 0).length;
  parts.push(rect(20, top + mapHeight + 22, 14, 14, MINE));
  parts.push(text(40, top + mapHeight + 34, `Countries of the researchers who cited my work (${shaded})`, { size: 13, fill: INK }));
  parts.push(rect(420, top + mapHeight + 22, 14, 14, "#e7e9ee"));
  parts.push(text(440, top + mapHeight + 34, "Countries with no citing researchers yet", { size: 13, fill: MUTED }));

  return wrap(parts.join(""), width, height);
}

export function renderChartSvg(spec: ChartSpec): ChartSvg {
  switch (spec.type) {
    case "world":
      return worldChart(spec);
    case "nobel":
      return nobelChart(spec);
    case "timeline":
      return timelineChart(spec);
    case "peers":
      return peersChart(spec);
  }
}
