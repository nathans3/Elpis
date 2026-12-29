/**
 * Figure screenshots: only PNG and JPEG are accepted. The declared type is
 * not trusted; the file signature decides, and the pixel size is read from
 * the image header (needed to lay the image out in DOCX and PDF).
 */

export type FigureMime = "image/png" | "image/jpeg";

export interface ImageInfo {
  mime: FigureMime;
  width: number;
  height: number;
}

const PNG_MAGIC = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

export function imageInfo(bytes: Uint8Array): ImageInfo | null {
  if (bytes.length >= 24 && PNG_MAGIC.every((byte, index) => bytes[index] === byte)) {
    // IHDR is always the first chunk: width and height at offsets 16 and 20.
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const width = view.getUint32(16);
    const height = view.getUint32(20);

    return width > 0 && height > 0 ? { mime: "image/png", width, height } : null;
  }

  if (bytes.length >= 4 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return jpegInfo(bytes);
  }

  return null;
}

function jpegInfo(bytes: Uint8Array): ImageInfo | null {
  let offset = 2;

  while (offset + 9 < bytes.length) {
    if (bytes[offset] !== 0xff) {
      return null;
    }

    const marker = bytes[offset + 1]!;

    // Padding bytes between markers.
    if (marker === 0xff) {
      offset += 1;
      continue;
    }

    const length = (bytes[offset + 2]! << 8) | bytes[offset + 3]!;

    // Start-of-frame markers (baseline, progressive, ...) carry the size.
    if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) {
      const height = (bytes[offset + 5]! << 8) | bytes[offset + 6]!;
      const width = (bytes[offset + 7]! << 8) | bytes[offset + 8]!;

      return width > 0 && height > 0 ? { mime: "image/jpeg", width, height } : null;
    }

    if (length < 2) {
      return null;
    }

    offset += 2 + length;
  }

  return null;
}

export type ImageValidationError = "empty_file" | "too_large" | "wrong_type" | "bad_signature" | "too_many_pixels";

/** Large enough for a full-page 300 dpi screenshot, small enough to bound memory. */
export const MAX_FIGURE_PIXELS = 40_000_000;

export function validateFigureImage(
  bytes: Uint8Array,
  declaredMime: string,
  maxBytes: number,
): { ok: true; info: ImageInfo } | { ok: false; error: ImageValidationError } {
  if (bytes.byteLength === 0) {
    return { ok: false, error: "empty_file" };
  }

  if (bytes.byteLength > maxBytes) {
    return { ok: false, error: "too_large" };
  }

  if (!["image/png", "image/jpeg", "image/jpg"].includes(declaredMime)) {
    return { ok: false, error: "wrong_type" };
  }

  const info = imageInfo(bytes);

  if (!info) {
    return { ok: false, error: "bad_signature" };
  }

  if (info.width * info.height > MAX_FIGURE_PIXELS) {
    return { ok: false, error: "too_many_pixels" };
  }

  return { ok: true, info };
}

/** Fit an image into a box, keeping its aspect ratio; never upscale. */
export function fitImage(
  width: number,
  height: number,
  maxWidth: number,
  maxHeight: number,
): { width: number; height: number } {
  const scale = Math.min(1, maxWidth / width, maxHeight / height);

  return { width: Math.round(width * scale), height: Math.round(height * scale) };
}

/** Figure images live only under "{petition_id}/figures/" and are named by hash. */
export function figurePathOk(petitionId: string, storagePath: string): boolean {
  return new RegExp(`^${petitionId.replace(/[^0-9a-zA-Z-]/g, "")}/figures/[0-9a-f]{64}\\.(png|jpg)$`).test(storagePath);
}
