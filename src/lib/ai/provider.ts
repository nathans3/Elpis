import "server-only";

/**
 * Server-side AI provider. The key never reaches the browser. With no key the
 * deterministic offline provider is used. Set AI_PROVIDER + AI_API_KEY (and
 * optional AI_BASE_URL / AI_MODEL) to use an OpenAI-compatible endpoint such as
 * GPT Luna.
 */

export interface AiRequest {
  promptId: string;
  promptVersion: string;
  system: string;
  facts: Record<string, unknown>;
}

export interface AiResult {
  provider: string;
  promptId: string;
  promptVersion: string;
  text: string;
}

export interface AiProvider {
  name: string;
  complete(request: AiRequest): Promise<AiResult>;
}

class OfflineProvider implements AiProvider {
  name = "offline";

  async complete(request: AiRequest): Promise<AiResult> {
    return {
      provider: this.name,
      promptId: request.promptId,
      promptVersion: request.promptVersion,
      text: "",
    };
  }
}

class OpenAiCompatibleProvider implements AiProvider {
  name = process.env.AI_PROVIDER ?? "luna";

  async complete(request: AiRequest): Promise<AiResult> {
    const apiKey = process.env.AI_API_KEY ?? "";
    const baseUrl = (
      process.env.AI_BASE_URL ?? "https://api.openai.com/v1"
    ).replace(/\/$/, "");
    const model = process.env.AI_MODEL ?? "gpt-4o-mini";

    const response = await fetch(`${baseUrl}/chat/completions`, {
      method: "POST",
      // A slow provider must not hang the Run button.
      signal: AbortSignal.timeout(120_000),
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model,
        temperature: 0.1,
        messages: [
          { role: "system", content: request.system },
          {
            role: "user",
            content: JSON.stringify({
              promptId: request.promptId,
              facts: request.facts,
            }),
          },
        ],
      }),
    });

    if (!response.ok) {
      throw new Error(`The AI provider answered ${response.status} ${response.statusText}`.trim());
    }

    const payload = (await response.json()) as {
      choices?: { message?: { content?: string } }[];
    };
    const text = payload.choices?.[0]?.message?.content ?? "";

    return {
      provider: this.name,
      promptId: request.promptId,
      promptVersion: request.promptVersion,
      text,
    };
  }
}

let cached: AiProvider | null = null;

export function getAiProvider(): AiProvider {
  if (cached) {
    return cached;
  }

  const providerName = process.env.AI_PROVIDER ?? "offline";
  const apiKey = process.env.AI_API_KEY ?? "";

  // "anthropic": Claude drafts the reasoning paragraphs (src/lib/ai/claude.ts);
  // this older task-note classifier stays offline then.
  if (providerName !== "offline" && providerName !== "anthropic" && apiKey.length > 0) {
    cached = new OpenAiCompatibleProvider();

    return cached;
  }

  cached = new OfflineProvider();

  return cached;
}
