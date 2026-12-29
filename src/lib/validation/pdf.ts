/**
 * PDF upload validation. Evidence must be genuine PDF files: we check the
 * declared MIME type AND the file signature ("magic bytes") so a renamed
 * non-PDF cannot slip through. Size limits guard against resource abuse.
 */

export const PDF_MIME = "application/pdf";
const PDF_MAGIC = [0x25, 0x50, 0x44, 0x46, 0x2d]; // "%PDF-"

export interface PdfValidationInput {
  declaredMime: string;
  byteSize: number;
  /** First bytes of the file, used for signature verification. */
  header: Uint8Array;
  maxBytes: number;
}

export interface PdfValidationResult {
  ok: boolean;
  errorCode?:
    | "empty_file"
    | "too_large"
    | "wrong_mime"
    | "bad_signature";
}

export function validatePdf(input: PdfValidationInput): PdfValidationResult {
  if (input.byteSize <= 0) {
    return { ok: false, errorCode: "empty_file" };
  }

  if (input.byteSize > input.maxBytes) {
    return { ok: false, errorCode: "too_large" };
  }

  if (input.declaredMime !== PDF_MIME) {
    return { ok: false, errorCode: "wrong_mime" };
  }

  if (!hasPdfSignature(input.header)) {
    return { ok: false, errorCode: "bad_signature" };
  }

  return { ok: true };
}

export function hasPdfSignature(header: Uint8Array): boolean {
  if (header.length < PDF_MAGIC.length) {
    return false;
  }

  return PDF_MAGIC.every((byte, index) => header[index] === byte);
}
