import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

const { parseCliResult } = await import("@/lib/ai/claude-cli");

describe("answers from the local Claude CLI", () => {
  it("reads the structured output, or JSON in the final text", () => {
    expect(parseCliResult(JSON.stringify({ is_error: false, structured_output: { a: 1 } }))).toEqual({ a: 1 });
    expect(parseCliResult(JSON.stringify({ is_error: false, result: "```json\n{\"a\":2}\n```" }))).toEqual({ a: 2 });
  });

  it("reports a CLI that is not signed in", () => {
    expect(() => parseCliResult(JSON.stringify({ is_error: true, result: "Not logged in · Please run /login" }))).toThrow(/Not logged in/);
  });
});
