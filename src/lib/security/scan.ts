import "server-only";
import { hasPdfSignature } from "@/lib/validation/pdf";

/**
 * Pluggable malware-scanning boundary. Uploads must pass this check before an
 * evidence file is marked usable by agents or included in exports. The default
 * implementation performs structural PDF sanity checks; a production deployment
 * can swap in a real scanner (e.g. ClamAV, a cloud AV API) behind this same
 * interface without touching callers.
 */

export interface ScanResult {
  clean: boolean;
  reason?: string;
}

export async function scanEvidence(bytes: Uint8Array): Promise<ScanResult> {
  if (!hasPdfSignature(bytes)) {
    return { clean: false, reason: "not_a_pdf" };
  }

  // Reject files that contain obvious active-content markers that have no place
  // in a static evidence PDF. This is a conservative heuristic, not a full AV.
  const head = new TextDecoder("latin1").decode(bytes.subarray(0, 4096));

  if (/\/JavaScript\b/.test(head) || /\/Launch\b/.test(head)) {
    return { clean: false, reason: "active_content" };
  }

  return { clean: true };
}
