import { describe, expect, it } from "vitest";
import { sameCitingWork } from "@/lib/research/citations-agent";

describe("one row per citing article", () => {
  const row = { citing_key: "pmid:37053266", citing_doi: "", citing_title: "High rifampicin peak plasma concentrations accelerate the slow phase of bacterial decline" };

  it("matches the same article keyed by PMID or by DOI", () => {
    expect(sameCitingWork(row, { key: "doi:10.1371/journal.pcbi.1011000", doi: "10.1371/journal.pcbi.1011000", title: "High rifampicin peak plasma concentrations accelerate the slow phase of bacterial decline" })).toBe(true);
    expect(sameCitingWork({ ...row, citing_doi: "10.1/X" }, { key: "other", doi: "10.1/x", title: "" })).toBe(true);
  });

  it("keeps different articles apart", () => {
    expect(sameCitingWork(row, { key: "doi:10.1/y", doi: "10.1/y", title: "Rifampicin resistance in clinical isolates" })).toBe(false);
    expect(sameCitingWork({ citing_title: "Review" }, { key: "k", doi: "", title: "Review" })).toBe(false);
  });
});
