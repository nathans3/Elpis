import "server-only";
import { existsSync } from "node:fs";
import path from "node:path";
import { Resvg } from "@resvg/resvg-js";
import type { ChartSpec } from "@/lib/types";
import { renderChartSvg } from "./charts";

/**
 * Rasterize generated charts for DOCX/PDF. Fonts are bundled (Liberation
 * Sans, SIL OFL 1.1, assets/fonts) so output never depends on system fonts.
 */

let fontPaths: string[] | null = null;

function fonts(): string[] {
  if (!fontPaths) {
    const dir = path.join(process.cwd(), "assets", "fonts");
    fontPaths = ["LiberationSans-Regular.ttf", "LiberationSans-Bold.ttf"].map((file) => path.join(dir, file));

    if (!fontPaths.every((file) => existsSync(file))) {
      throw new Error("chart_fonts_missing");
    }
  }

  return fontPaths;
}

export interface ChartPng {
  png: Buffer;
  /** Size in CSS pixels (the PNG itself is drawn at `scale` × this size). */
  width: number;
  height: number;
}

export function chartToPng(spec: ChartSpec, scale = 2): ChartPng {
  const chart = renderChartSvg(spec);
  const resvg = new Resvg(chart.svg, {
    fitTo: { mode: "width", value: Math.round(chart.width * scale) },
    font: {
      fontFiles: fonts(),
      loadSystemFonts: false,
      defaultFontFamily: "Liberation Sans",
      sansSerifFamily: "Liberation Sans",
    },
    background: "#ffffff",
  });

  return { png: resvg.render().asPng(), width: chart.width, height: chart.height };
}
