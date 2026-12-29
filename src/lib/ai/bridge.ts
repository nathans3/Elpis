import "server-only";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import type { z } from "zod/v4";
import { askClaudeCli } from "./claude-cli";

/**
 * Development only: answer Elpis's Claude requests from a Claude Code session
 * instead of the Claude API (AI_PROVIDER=claude-code, CLAUDE_BRIDGE_DIR set).
 *
 * Each request is written to <dir>/requests/<id>.json (with any PDF beside it
 * in <dir>/files/<id>.pdf); Elpis then waits for <dir>/answers/<id>.json:
 *   { "data": <JSON matching the request's schema>, "pages": { "<url>": "<page text>" } }
 * The answer is validated against the same schema as an API answer would be,
 * and every quotation still goes through the usual page and PDF checks.
 * Never used in production.
 */

export type BridgeKind = "research" | "read_pdf" | "read_document" | "argument";

/**
 * AI_PROVIDER=claude-code: with CLAUDE_BRIDGE_DIR set, requests are answered
 * by hand from files; without it, by the local `claude` CLI (claude-cli.ts),
 * which uses your signed-in Claude plan instead of an API key.
 */
export function bridgeEnabled(): boolean {
  return process.env.NODE_ENV !== "production" && process.env.AI_PROVIDER === "claude-code";
}

const POLL_MS = 1500;
const TIMEOUT_MS = Number(process.env.CLAUDE_BRIDGE_TIMEOUT_MS ?? 45 * 60 * 1000);

export async function askBridge<T>(
  kind: BridgeKind,
  request: { system: string; prompt: string; jsonSchema: Record<string, unknown>; pdf?: Uint8Array; options?: Record<string, unknown> },
  schema: z.ZodType<T>,
): Promise<{ data: T; pages: Map<string, string> }> {
  const dir = process.env.CLAUDE_BRIDGE_DIR?.trim() ?? "";

  if (!dir) {
    const answer = await askClaudeCli(kind, request);

    return { data: schema.parse(answer.data), pages: new Map(Object.entries(answer.pages)) };
  }

  const id = `${new Date().toISOString().replace(/[:.]/g, "-")}-${kind}-${randomUUID().slice(0, 8)}`;

  for (const sub of ["requests", "answers", "files", "done"]) mkdirSync(join(dir, sub), { recursive: true });

  let pdfPath: string | null = null;

  if (request.pdf) {
    pdfPath = join(dir, "files", `${id}.pdf`);
    writeFileSync(pdfPath, Buffer.from(request.pdf));
  }

  writeFileSync(
    join(dir, "requests", `${id}.json`),
    JSON.stringify({ id, kind, createdAt: new Date().toISOString(), system: request.system, prompt: request.prompt, pdfPath, options: request.options ?? {}, schema: request.jsonSchema }, null, 2),
  );

  const answerPath = join(dir, "answers", `${id}.json`);
  const started = Date.now();

  while (Date.now() - started < TIMEOUT_MS) {
    if (existsSync(answerPath)) {
      // Give a writer a moment to finish the file.
      await new Promise((resolve) => setTimeout(resolve, 300));
      const raw = JSON.parse(readFileSync(answerPath, "utf8")) as { data?: unknown; pages?: Record<string, string>; error?: string };

      writeFileSync(join(dir, "done", `${id}.json`), JSON.stringify({ request: id, answeredAfterMs: Date.now() - started }));

      if (raw.error) throw new Error(`bridge_${raw.error}`);

      return { data: schema.parse(raw.data), pages: new Map(Object.entries(raw.pages ?? {})) };
    }

    await new Promise((resolve) => setTimeout(resolve, POLL_MS));
  }

  throw new Error("bridge_timeout");
}
