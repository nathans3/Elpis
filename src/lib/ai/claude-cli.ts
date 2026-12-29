import "server-only";
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { BridgeKind } from "./bridge";

/**
 * Development only: answer a Claude request with the local Claude Code CLI
 * (`claude -p`), signed in with your own Claude account, so the calls count
 * against your Claude plan instead of an API key. Each call runs in an empty
 * temporary folder with no project settings, hooks or MCP servers, and only
 * the tools its kind needs (web search and fetch for research, Read for a PDF,
 * none for writing). The answer is validated by the caller like any API answer.
 */

const TIMEOUT_MS = Number(process.env.CLAUDE_CLI_TIMEOUT_MS ?? 15 * 60 * 1000);
const FALLBACK_MODEL = "sonnet";
const MAX_PARALLEL =Math.max(1, Number(process.env.CLAUDE_CLI_PARALLEL ?? 2));

const TOOLS: Record<BridgeKind, string[]> = {
  research: ["WebSearch", "WebFetch"],
  read_pdf: ["Read"],
  read_document: ["Read"],
  argument: [],
};

let running = 0;
const waiting: (() => void)[] = [];

async function slot<T>(work: () => Promise<T>): Promise<T> {
  if (running >= MAX_PARALLEL) await new Promise<void>((resolve) => waiting.push(resolve));
  running += 1;

  try {
    return await work();
  } finally {
    running -= 1;
    waiting.shift()?.();
  }
}

function run(args: string[], cwd: string): Promise<string> {
  return new Promise((resolve, reject) => {
    // Use the signed-in Claude account, never an API key the server happens to
    // have, and none of the settings of a Claude Code session that started the server.
    const env: NodeJS.ProcessEnv = Object.fromEntries(
      Object.entries(process.env).filter(
        ([name]) => name === "CLAUDE_CODE_OAUTH_TOKEN" || !(name.startsWith("ANTHROPIC_") || name.startsWith("CLAUDE_CODE_") || name === "CLAUDECODE" || name.startsWith("CLAUDE_AGENT_SDK")),
      ),
    ) as NodeJS.ProcessEnv;

    const child = spawn(process.env.CLAUDE_CLI_PATH?.trim() || "claude", args, { cwd, env, stdio: ["ignore", "pipe", "pipe"] });
    let out = "";
    let err = "";
    const timer = setTimeout(() => child.kill("SIGTERM"), TIMEOUT_MS);

    child.stdout.on("data", (chunk) => (out += chunk));
    child.stderr.on("data", (chunk) => (err += chunk));
    child.on("error", (error) => {
      clearTimeout(timer);
      reject(new Error(`claude_cli_missing: ${error.message}`));
    });
    child.on("close", (code) => {
      clearTimeout(timer);

      if (code === 0 || out.trim().startsWith("{")) resolve(out);
      else reject(new Error(`claude_cli_failed (${code}): ${(err || out).trim().slice(0, 400)}`));
    });
  });
}

/** The JSON the CLI's structured-output run returned. */
export function parseCliResult(stdout: string): unknown {
  const result = JSON.parse(stdout) as { is_error?: boolean; result?: string; structured_output?: unknown; subtype?: string };

  if (result.is_error) throw new Error(`claude_cli_error: ${(result.result ?? result.subtype ?? "").slice(0, 400)}`);
  if (result.structured_output !== undefined) return result.structured_output;

  // Older CLIs: the JSON is the final text, possibly in a code fence.
  const text = (result.result ?? "").trim().replace(/^```(?:json)?\s*|\s*```$/g, "");

  return JSON.parse(text);
}

export async function askClaudeCli(
  kind: BridgeKind,
  request: { system: string; prompt: string; jsonSchema: Record<string, unknown>; pdf?: Uint8Array; options?: Record<string, unknown> },
): Promise<{ data: unknown; pages: Record<string, string> }> {
  return slot(async () => {
    const dir = mkdtempSync(join(tmpdir(), "elpis-claude-"));

    try {
      const prompt = [request.prompt];

      if (request.pdf) {
        writeFileSync(join(dir, "document.pdf"), Buffer.from(request.pdf));
        prompt.push("", `The document is the PDF at ${join(dir, "document.pdf")}. Read all of it with the Read tool (every page) before answering.`);
      }

      const research = kind === "research";
      const options = request.options ?? {};

      if (research) {
        prompt.push(
          "",
          `Use web search (at most ${options.maxSearches ?? 12} searches) and read pages (at most ${options.maxFetches ?? 12}).`,
          "Put your answer in `data`. In `pages`, give for each page you read its URL and the exact text you relied on from it, copied word for word.",
        );
      }

      const schema = research
        ? { type: "object", properties: { data: request.jsonSchema, pages: { type: "object", additionalProperties: { type: "string" } } }, required: ["data"] }
        : request.jsonSchema;
      const tools = TOOLS[kind];
      const args = (model: string) => [
        "-p",
        prompt.join("\n"),
        "--output-format",
        "json",
        "--json-schema",
        JSON.stringify(schema),
        "--system-prompt",
        request.system,
        "--tools",
        tools.join(","),
        ...(tools.length ? ["--allowedTools", ...tools] : []),
        "--setting-sources",
        "",
        "--strict-mcp-config",
        "--no-session-persistence",
        "--model",
        model,
        ...(request.pdf ? ["--add-dir", dir] : []),
      ];
      const model = process.env.CLAUDE_CLI_MODEL?.trim() || "opus";
      let output: unknown;

      try {
        output = parseCliResult(await run(args(model), dir));
      } catch (error) {
        // A policy decline (e.g. research on a virus paper) is retried once on
        // the fallback model, as the API path does with `fallbacks: "default"`.
        if (!(error instanceof Error) || !/Usage Policy/i.test(error.message) || model === FALLBACK_MODEL) throw error;

        output = parseCliResult(await run(args(FALLBACK_MODEL), dir));
      }

      if (!research) return { data: output, pages: {} };

      const wrapped = (output ?? {}) as { data?: unknown; pages?: Record<string, string> };

      return { data: wrapped.data, pages: wrapped.pages ?? {} };
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
}
