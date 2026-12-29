import { describe, expect, it } from "vitest";
import {
  extractUniqueJournals,
  normalizeJournalName,
  selectRepresentative,
} from "@/lib/research/journals";
import { validateQuoteIntegrity, verifySource } from "@/lib/research/verify";
import { row } from "../helpers/factories";

describe("normalizeJournalName", () => {
  it("normalizes punctuation and ampersands", () => {
    expect(normalizeJournalName("Science & Signaling")).toBe("science and signaling");
  });
});

describe("extractUniqueJournals", () => {
  it("de-duplicates journals and counts frequency", () => {
    const rows = [
      row({ values: { journal: "PLoS One" } }),
      row({ values: { journal: "PLOS ONE" } }),
      row({ values: { journal: "Science Signaling" } }),
    ];
    const journals = extractUniqueJournals(rows, "journal");

    expect(journals).toHaveLength(2);
    const plos = journals.find((j) => j.key === "plos one");
    expect(plos?.frequency).toBe(2);
  });
});

describe("selectRepresentative", () => {
  it("prioritizes highest frequency and defers the rest", () => {
    const journals = [
      { name: "A", key: "a", frequency: 1 },
      { name: "B", key: "b", frequency: 3 },
      { name: "C", key: "c", frequency: 2 },
    ];
    const { selected, deferred } = selectRepresentative(journals, 2);

    expect(selected.map((j) => j.name)).toEqual(["B", "C"]);
    expect(deferred.map((j) => j.name)).toEqual(["A"]);
  });

  it("returns everything when under the limit", () => {
    const journals = [{ name: "A", key: "a", frequency: 1 }];
    expect(selectRepresentative(journals, 8).deferred).toHaveLength(0);
  });
});

describe("verifySource", () => {
  it("accepts an official domain matching the journal name", () => {
    const result = verifySource({
      journalName: "Journal of Experimental Medicine",
      url: "https://rupress.org/jem/pages/about",
      pageTitle: "About Journal of Experimental Medicine",
    });

    expect(result.ok).toBe(true);
    expect(result.resolvedDomain).toBe("rupress.org");
  });

  it("rejects aggregator sources", () => {
    const result = verifySource({
      journalName: "eLife",
      url: "https://en.wikipedia.org/wiki/ELife",
      pageTitle: "eLife - Wikipedia",
    });

    expect(result.ok).toBe(false);
    expect(result.reasons).toContain("aggregator_or_index");
  });

  it("rejects a name mismatch", () => {
    const result = verifySource({
      journalName: "Nature Communications",
      url: "https://example.com/some-other-journal",
      pageTitle: "Totally Different Publication",
    });

    expect(result.ok).toBe(false);
    expect(result.reasons).toContain("name_mismatch");
  });
});

describe("validateQuoteIntegrity", () => {
  it("requires the emphasis phrase to be verbatim", () => {
    const result = validateQuoteIntegrity("publishes original research", "novel");
    expect(result.ok).toBe(false);
    expect(result.reason).toBe("emphasis_not_verbatim");
  });

  it("accepts a verbatim emphasis phrase", () => {
    const result = validateQuoteIntegrity("publishes original research", "original");
    expect(result.ok).toBe(true);
  });
});
