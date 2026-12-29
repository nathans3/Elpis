import "server-only";
import { chartToPng } from "@/lib/figures/raster";
import { fitImage } from "@/lib/figures/image";
import { listFigures, listImagePaths, type AssembledPetition } from "./assemble";

/**
 * Every figure in the letter as image bytes, keyed by figure id: generated
 * charts are rasterized here, uploaded screenshots come from the loader.
 * Sizes are in points (1/72 in), already fitted to the given box.
 */
export interface PreparedFigure {
  bytes: Uint8Array;
  mime: "image/png" | "image/jpeg";
  width: number;
  height: number;
}

export function prepareFigures(
  petition: AssembledPetition,
  box: { maxWidth: number; maxHeight: number; asideBox?: { maxWidth: number; maxHeight: number } },
): Map<string, PreparedFigure> {
  const prepared = new Map<string, PreparedFigure>();
  const asideBox = box.asideBox ?? { maxWidth: 150, maxHeight: 110 };

  // Logos beside paragraphs, keyed "aside:<storage path>" (see pdf.ts asideId).
  for (const { storagePath } of listImagePaths(petition)) {
    const image = petition.figureImages?.[storagePath];
    const key = `aside:${storagePath}`;

    if (image && !prepared.has(key)) {
      // Logos may be scaled up to the box (they are usually small screenshots).
      const scale = Math.min(asideBox.maxWidth / image.width, asideBox.maxHeight / image.height);
      prepared.set(key, { bytes: image.bytes, mime: image.mime, width: Math.round(image.width * scale), height: Math.round(image.height * scale) });
    }
  }

  for (const figure of listFigures(petition)) {
    if (prepared.has(figure.id)) {
      continue;
    }

    if (figure.chart) {
      const chart = chartToPng(figure.chart);
      // Charts are drawn to span the text width.
      const scale = Math.min(box.maxWidth / chart.width, box.maxHeight / chart.height);
      prepared.set(figure.id, {
        bytes: new Uint8Array(chart.png),
        mime: "image/png",
        width: Math.round(chart.width * scale),
        height: Math.round(chart.height * scale),
      });
      continue;
    }

    const image = figure.image ? petition.figureImages?.[figure.image.storagePath] : undefined;

    if (image) {
      // Screenshots: 96 px per inch, never enlarged beyond that.
      const size = fitImage(image.width * 0.75, image.height * 0.75, box.maxWidth, box.maxHeight);
      prepared.set(figure.id, { bytes: image.bytes, mime: image.mime, ...size });
    }
  }

  return prepared;
}
