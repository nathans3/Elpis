import "server-only";

/**
 * OpenAlex requests for the research jobs. OpenAlex shares one small free
 * daily budget per IP address unless an API key is set: OPENALEX_API_KEY
 * (free at openalex.org/settings/api) gives the app its own budget.
 * OPENALEX_EMAIL is an optional app mailbox, never a user's address.
 */

export type Json = Record<string, unknown>;

/**
 * OpenAlex refused because the free daily budget is used up (or the key's).
 * Jobs stop at the first one instead of retrying every item.
 */
export class OpenAlexBudgetError extends Error {
  constructor() {
    super(
      "OpenAlex's daily budget is used up (it resets at midnight UTC). Add a free OPENALEX_API_KEY (openalex.org/settings/api) to the server, or run this again after the reset.",
    );
  }
}

/** Throws OpenAlexBudgetError when a 429 answer says the budget is exhausted. */
export async function checkOpenAlexBudget(response: Response): Promise<void> {
  if (response.status !== 429) return;

  const body = await response.clone().text().catch(() => "");

  if (/budget|rate limit exceeded/i.test(body)) throw new OpenAlexBudgetError();
}

export function openAlexUrl(path: string, params: Record<string, string>): string {
  const query = new URLSearchParams(params);

  if (process.env.OPENALEX_EMAIL) query.set("mailto", process.env.OPENALEX_EMAIL);
  if (process.env.OPENALEX_API_KEY) query.set("api_key", process.env.OPENALEX_API_KEY);

  return `https://api.openalex.org/${path.replace(/^\//, "")}?${query.toString()}`;
}

/** The URL as printed on an exhibit (no key). */
export function openAlexPublicUrl(path: string, params: Record<string, string>): string {
  return `https://api.openalex.org/${path.replace(/^\//, "")}?${new URLSearchParams(params).toString()}`;
}

export async function openAlexGet(path: string, params: Record<string, string>): Promise<Json | null> {
  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      const response = await fetch(openAlexUrl(path, params), { signal: AbortSignal.timeout(30_000) });

      await checkOpenAlexBudget(response);

      if (response.status === 429 || response.status >= 500) {
        await new Promise((resolve) => setTimeout(resolve, 1500 * (attempt + 1)));
        continue;
      }

      return response.ok ? ((await response.json()) as Json) : null;
    } catch (error) {
      if (error instanceof OpenAlexBudgetError) throw error;

      await new Promise((resolve) => setTimeout(resolve, 1000));
    }
  }

  return null;
}

export const arr = (value: unknown): Json[] => (Array.isArray(value) ? (value as Json[]) : []);
export const str = (value: unknown): string => (typeof value === "string" ? value : typeof value === "number" ? String(value) : "");
export const num = (value: unknown): number => (typeof value === "number" && Number.isFinite(value) ? value : 0);
