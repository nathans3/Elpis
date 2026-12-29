import { describe, expect, it } from "vitest";
import { checkDraftGrounding, extractQuotes } from "@/lib/validation/grounding";
import type { DraftBlock } from "@/lib/types";
import { evidence } from "../helpers/factories";

describe("extractQuotes", () => {
  it("extracts quoted passages from runs", () => {
    const blocks: DraftBlock[] = [
      {
        kind: "paragraph",
        runs: [{ text: 'The policy states \u201cpublishes original research\u201d here.' }],
      },
    ];
    expect(extractQuotes(blocks)).toContain("publishes original research");
  });
});

describe("checkDraftGrounding", () => {
  it("flags citations to missing evidence", () => {
    const blocks: DraftBlock[] = [
      { kind: "paragraph", runs: [{ text: "", exhibitRef: ["missing"] }] },
    ];
    const warnings = checkDraftGrounding(blocks, { evidence: [] });
    expect(warnings.some((w) => w.level === "critical")).toBe(true);
  });

  it("accepts a quote backed by verified research", () => {
    const research = evidence({
      id: "ev-1",
      source: "agent_research",
      verificationStatus: "verified",
      researchMeta: {
        sourceUrl: "https://rupress.org",
        resolvedDomain: "rupress.org",
        officialDomainVerified: true,
        retrievedAt: "2024-01-01T00:00:00Z",
        quote: "the journal publishes original research findings",
        emphasisPhrase: "original",
        query: "JEM",
      },
    });

    const blocks: DraftBlock[] = [
      {
        kind: "paragraph",
        runs: [{ text: '\u201cthe journal publishes original research findings\u201d' }],
      },
    ];

    const warnings = checkDraftGrounding(blocks, { evidence: [research] });
    expect(warnings.some((w) => w.level === "critical")).toBe(false);
  });

  it("flags a quote with no backing source", () => {
    const blocks: DraftBlock[] = [
      {
        kind: "paragraph",
        runs: [{ text: '\u201cthis is an invented editorial policy quote\u201d' }],
      },
    ];
    const warnings = checkDraftGrounding(blocks, { evidence: [] });
    expect(warnings.some((w) => w.level === "critical")).toBe(true);
  });
});
