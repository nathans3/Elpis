import { describe, expect, it } from "vitest";
import { blankFields, confirmationValue, reviewState, tableHash } from "@/lib/records/review";
import { cardBlanks, parsePmidList, type PmidCard } from "@/components/intake/PmidIntake";
import type { EvidenceRow } from "@/lib/types";

const row = (id: string, values: Record<string, string>, evidenceItemIds: string[] = []): EvidenceRow => ({
  id,
  petitionId: "p",
  criterionKey: "authorship",
  tableKey: "publications",
  rowIndex: 0,
  values,
  evidenceItemIds,
});

describe("PMID entry", () => {
  it("reads PMIDs pasted one per line, comma separated, or as PubMed links", () => {
    expect(parsePmidList("33087458\n32051327, https://pubmed.ncbi.nlm.nih.gov/12345678/ 33087458")).toEqual(["33087458", "32051327", "12345678"]);
  });

  it("asks for whatever PubMed could not fill", () => {
    const card: PmidCard = {
      pmid: "1",
      status: "found",
      values: { year: "", journal: "Cells", title: "A paper", author_position: "", author_role: "", author_count: "" },
      years: ["2019", "2020"],
      issns: [],
      authors: [],
      confidence: "none",
      candidates: [],
      pickedByUser: false,
      roleEditedByUser: false,
      pmcid: "",
      autofilled: ["journal", "title"],
      upload: null,
    };

    expect(cardBlanks(card)).toEqual(["year", "author_position"]);
    expect(cardBlanks({ ...card, values: { ...card.values, year: "2020", author_position: "2" } })).toEqual([]);
  });
});

describe("confirming a table", () => {
  const rows = [row("a", { year: "2020", journal: "Cells", title: "T" }), row("b", { year: "2021", journal: "Autophagy", title: "U" })];

  it("is needed once, and again after anything changes", () => {
    expect(reviewState({}, "publications", rows).state).toBe("not_reviewed");

    const review = { publications: confirmationValue(rows, new Date("2026-11-10T00:00:00Z")) };
    expect(reviewState(review, "publications", rows)).toEqual({ state: "confirmed", confirmedAt: "2026-11-10T00:00:00.000Z" });

    const edited = [rows[0]!, row("b", { year: "2022", journal: "Autophagy", title: "U" })];
    expect(reviewState(review, "publications", edited).state).toBe("changed");
    expect(reviewState(review, "publications", [rows[0]!]).state).toBe("changed");
  });

  it("cannot be confirmed while cells are missing", () => {
    const flagged = [row("a", { year: "2020", journal: "", title: "T", needs_input: "journal" })];

    expect(blankFields(flagged[0]!)).toEqual(["journal"]);
    expect(reviewState({}, "publications", flagged)).toEqual({ state: "needs_input", count: 1 });
    expect(reviewState({}, "publications", [row("a", { year: "", journal: "J", title: "T" })], ["year"]).state).toBe("needs_input");
  });

  it("ignores bookkeeping that does not change what the user saw", () => {
    const checked = [row("a", { year: "2020", journal: "Cells", title: "T", verification: "verified" })];
    const unchecked = [row("a", { year: "2020", journal: "Cells", title: "T", verification: "pending" })];

    expect(tableHash(checked)).toBe(tableHash(unchecked));
  });
});
