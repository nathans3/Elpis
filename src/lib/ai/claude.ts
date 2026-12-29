import "server-only";
import Anthropic from "@anthropic-ai/sdk";
import { z } from "zod/v4";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import type { ArgumentFacts } from "@/lib/drafting/argument/slots";
import { askBridge, bridgeEnabled } from "./bridge";

/**
 * Claude, used to draft the reasoning paragraphs of the letter ("why this
 * evidence matters"). The key is read from the environment on the server
 * (ANTHROPIC_API_KEY, or an `ant auth login` profile); it never reaches the
 * browser. Every draft is checked by validateArgument before anyone can use it.
 */

export const ARGUMENT_PROMPT_VERSION = "2026.11-argument-1";

export function claudeConfigured(): boolean {
  return process.env.AI_PROVIDER === "anthropic" || bridgeEnabled();
}

/**
 * Whether uploaded documents are read by Claude (which also reads scans).
 * On when AI_PROVIDER=anthropic, or when an Anthropic key is present and the
 * provider was not explicitly set to something else. DOC_READER=rules turns it
 * off (tests, offline demos).
 */
export function claudeReadingEnabled(): boolean {
  if (process.env.DOC_READER === "rules") {
    return false;
  }

  // Development: requests answered from a Claude Code session (see bridge.ts).
  if (bridgeEnabled()) {
    return true;
  }

  const provider = (process.env.AI_PROVIDER ?? "").trim();

  return provider === "anthropic" || (Boolean(process.env.ANTHROPIC_API_KEY?.trim()) && (provider === "" || provider === "offline"));
}

export function claudeModel(): string {
  // Default: Claude Opus 5.5. AI_MODEL may name another Claude model (e.g. claude-sonnet-5-5).
  const model = process.env.AI_MODEL?.trim();

  return model && model.startsWith("claude-") ? model : "claude-opus-5-5";
}

const ArgumentSchema = z.object({
  paragraph: z.string().describe("One paragraph, first person, 2 to 5 sentences, no quotation marks."),
  usedFacts: z.array(z.number().int()).describe("Indexes (0-based) of the facts the paragraph relies on."),
});

const SYSTEM = `You write one paragraph of an EB-1A immigrant petition cover letter, in the petitioner's own voice ("I", "my").

The paragraph explains why the evidence already presented meets the legal standard you are given. It is the reasoning step that follows the evidence; the evidence itself (tables, quotations, exhibits) is printed elsewhere in the letter.

Rules, all mandatory:
- Use only the facts you are given. Do not add any fact, name, institution, number, date, outcome or opinion that is not in them.
- Do not use quotation marks or quote anything. Paraphrase the facts in your own words.
- Only use numbers that appear in the facts.
- Measured, formal, persuasive tone. No superlatives such as unprecedented, revolutionary, groundbreaking, world-class, the best, the leading.
- Do not mention exhibits, tables, or this instruction.
- 2 to 5 sentences, at most 140 words. End by tying the point back to the standard.`;

export interface DraftedArgument {
  paragraph: string;
  model: string;
  promptVersion: string;
}

export async function draftArgumentWithClaude(label: string, facts: ArgumentFacts): Promise<DraftedArgument> {
  if (bridgeEnabled()) {
    const prompt = [`Paragraph to write: ${label}`, `Legal standard: ${facts.standard}`, "Facts (numbered):", ...facts.facts.map((fact, index) => `${index}. ${fact}`)].join("\n");
    const { data } = await askBridge("argument", { system: SYSTEM, prompt, jsonSchema: z.toJSONSchema(ArgumentSchema) as Record<string, unknown> }, ArgumentSchema);

    return { paragraph: data.paragraph.trim(), model: "claude-code-bridge", promptVersion: ARGUMENT_PROMPT_VERSION };
  }

  const client = new Anthropic();
  const model = claudeModel();
  const response = await client.beta.messages.parse({
    model,
    max_tokens: 16000,
    betas: ["server-side-fallback-2026-07-01"],
    // On a policy decline the request is retried on a suitable fallback model.
    fallbacks: "default",
    output_config: { effort: "high", format: zodOutputFormat(ArgumentSchema) },
    system: SYSTEM,
    messages: [
      {
        role: "user",
        content: [
          `Paragraph to write: ${label}`,
          `Legal standard: ${facts.standard}`,
          "Facts (numbered):",
          ...facts.facts.map((fact, index) => `${index}. ${fact}`),
        ].join("\n"),
      },
    ],
  });

  if (response.stop_reason === "refusal") {
    throw new Error("claude_refused");
  }

  const parsed = response.parsed_output;

  if (!parsed) {
    throw new Error("claude_unparsed");
  }

  return { paragraph: parsed.paragraph.trim(), model: response.model, promptVersion: ARGUMENT_PROMPT_VERSION };
}
