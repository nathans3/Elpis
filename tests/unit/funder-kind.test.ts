import { describe, expect, it } from "vitest";
import { funderKind, funderKindPhrase } from "@/lib/drafting/publications";

describe("funder wording", () => {
  it("tells government agencies from foundations", () => {
    expect(funderKind("National Institute of Allergy and Infectious Diseases (NIH)")).toBe("government");
    expect(funderKind("Wellcome Trust")).toBe("foundation");
    expect(funderKind("Howard Hughes Medical Institute")).toBe("foundation");
    expect(funderKind("Acme Bio Inc.")).toBe("unknown");
  });

  it("never calls a charity a government agency", () => {
    expect(funderKindPhrase(["National Institutes of Health", "Wellcome Trust"], true)).toBe("government agencies and research foundations");
    expect(funderKindPhrase(["National Institutes of Health", "NIGMS"], false)).toBe("multiple government agencies");
    expect(funderKindPhrase(["National Institutes of Health"], false, false)).toBe("a government agency");
    expect(funderKindPhrase(["Wellcome Trust", "Acme Bio Inc."], false)).toBe("multiple research funding agencies");
  });
});
