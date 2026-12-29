import { claudeReadingEnabled } from "@/lib/ai/claude";
import { ok } from "@/lib/api/respond";
import { captureHealth } from "@/lib/pipeline/capture";

let cached: { at: number; value: Awaited<ReturnType<typeof captureHealth>> } | null = null;

/**
 * What the server can do: whether uploads are read by Claude, whether web
 * pages can be printed as PDFs (headless browser), and whether OpenAlex has
 * its own API key (otherwise a small shared daily budget).
 */
export async function GET() {
  if (!cached || Date.now() - cached.at > 10 * 60 * 1000) {
    cached = { at: Date.now(), value: await captureHealth() };
  }

  return ok({
    claudeReading: claudeReadingEnabled(),
    pageCapture: cached.value,
    openalexKey: Boolean(process.env.OPENALEX_API_KEY?.trim()),
  });
}

export const dynamic = "force-dynamic";
