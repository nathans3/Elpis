import { describe, expect, it } from "vitest";
import { evaluateCompletion } from "@/lib/criteria/completion";
import { validateRow } from "@/lib/validation/schemas";
import { row } from "../helpers/factories";

describe("validateRow", () => {
  it("requires required fields", () => {
    const result = validateRow("judging", "manuscript_reviews", {}, []);
    expect(result.ok).toBe(false);
    expect(result.errors).toContain("required:year");
  });

  it("requires the review completion PDF", () => {
    const result = validateRow(
      "judging",
      "manuscript_reviews",
      { year: "2021", journal: "PeerJ", manuscript_title: "T" },
      [],
    );
    expect(result.ok).toBe(false);
    expect(result.errors).toContain("required:completion_pdf");
  });

  it("accepts the completion PDF as a named field, with an optional invitation", () => {
    const completion = "11111111-1111-4111-8111-111111111111";
    const invitation = "22222222-2222-4222-8222-222222222222";

    expect(validateRow("judging", "manuscript_reviews", { year: "2021", journal: "PeerJ", manuscript_title: "T", completion_pdf: completion }, [completion]).ok).toBe(true);
    expect(
      validateRow("judging", "manuscript_reviews", { year: "2021", journal: "PeerJ", manuscript_title: "T", completion_pdf: completion, invitation_pdf: invitation }, [completion, invitation]).ok,
    ).toBe(true);
  });

  it("validates a year field", () => {
    const result = validateRow(
      "judging",
      "manuscript_reviews",
      { year: "20x1", journal: "PeerJ", manuscript_title: "T" },
      [],
    );
    expect(result.errors).toContain("invalid_year:year");
  });

  it("passes a complete row", () => {
    const result = validateRow(
      "judging",
      "manuscript_reviews",
      { year: "2021", journal: "PeerJ", manuscript_title: "T" },
      ["ev-1"],
    );
    expect(result.ok).toBe(true);
  });
});

describe("evaluateCompletion", () => {
  it("is incomplete when the required table has no valid rows", () => {
    const result = evaluateCompletion({
      criterionKey: "judging",
      inputs: {},
      rowsByTable: {},
    });

    expect(result.complete).toBe(false);
    expect(result.requirements.some((r) => r.id === "table:manuscript_reviews")).toBe(
      true,
    );
  });

  it("is complete when required inputs and shared review rows are satisfied", () => {
    const result = evaluateCompletion({
      criterionKey: "judging",
      inputs: {},
      rowsByTable: {
        manuscript_reviews: [
          row({
            criterionKey: "judging",
            values: { year: "2021", journal: "PeerJ", manuscript_title: "T" },
            evidenceItemIds: ["ev-1"],
          }),
        ],
      },
    });

    expect(result.complete).toBe(true);
  });

  it("prospective benefit needs no extra inputs (the statement is optional)", () => {
    const result = evaluateCompletion({
      criterionKey: "prospective_benefit",
      inputs: {},
      rowsByTable: {},
    });
    expect(result.complete).toBe(true);
  });
});
