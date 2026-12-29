import { describe, expect, it } from "vitest";
import { hasPdfSignature, validatePdf } from "@/lib/validation/pdf";

const pdfHeader = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x37]);
const notPdf = new Uint8Array([0x50, 0x4b, 0x03, 0x04]);

describe("hasPdfSignature", () => {
  it("accepts a real PDF header", () => {
    expect(hasPdfSignature(pdfHeader)).toBe(true);
  });

  it("rejects a non-PDF header", () => {
    expect(hasPdfSignature(notPdf)).toBe(false);
  });
});

describe("validatePdf", () => {
  const base = {
    declaredMime: "application/pdf",
    byteSize: 2048,
    header: pdfHeader,
    maxBytes: 1_000_000,
  };

  it("accepts a valid pdf", () => {
    expect(validatePdf(base).ok).toBe(true);
  });

  it("rejects empty files", () => {
    expect(validatePdf({ ...base, byteSize: 0 }).errorCode).toBe("empty_file");
  });

  it("rejects oversized files", () => {
    expect(validatePdf({ ...base, byteSize: 2_000_000 }).errorCode).toBe(
      "too_large",
    );
  });

  it("rejects a wrong mime type", () => {
    expect(validatePdf({ ...base, declaredMime: "image/png" }).errorCode).toBe(
      "wrong_mime",
    );
  });

  it("rejects a spoofed extension via signature check", () => {
    expect(validatePdf({ ...base, header: notPdf }).errorCode).toBe(
      "bad_signature",
    );
  });
});
