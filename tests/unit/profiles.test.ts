import { describe, expect, it } from "vitest";
import { planProfiles } from "@/lib/records/profiles";
import { row } from "../helpers/factories";

const pubs = [
  row({ id: "p1", criterionKey: "authorship", tableKey: "publications", rowIndex: 0, values: { journal: "eLife" } }),
  row({ id: "p2", criterionKey: "authorship", tableKey: "publications", rowIndex: 1, values: { journal: "PLoS One" } }),
];
const reviews = [
  row({ id: "r1", criterionKey: "judging", tableKey: "manuscript_reviews", values: { journal: "PLOS ONE" } }),
  row({ id: "r2", criterionKey: "judging", tableKey: "manuscript_reviews", values: { journal: "Cells" } }),
];

describe("shared profile planning", () => {
  it("creates one journal profile per journal with its roles, plus the employer", () => {
    const plan = planProfiles({
      rows: [...pubs, ...reviews],
      employer: "University of California, San Diego",
      issnsByJournal: { elife: ["2050084X"] },
    });
    const journals = plan.writes.filter((w) => w.tableKey === "journal_profiles").map((w) => w.values);

    expect(journals).toEqual([
      expect.objectContaining({ journal: "eLife", journal_key: "elife", roles: "published", issn: "2050-084X", source: "pipeline" }),
      expect.objectContaining({ journal: "PLoS One", journal_key: "plos one", roles: "published,reviewed" }),
      expect.objectContaining({ journal: "Cells", roles: "reviewed" }),
    ]);
    expect(plan.writes.find((w) => w.tableKey === "institutions")?.values).toMatchObject({
      institution: "University of California, San Diego",
      roles: "employer",
    });
  });

  it("is idempotent and never deletes profiles the user filled in", () => {
    const existing = [
      row({ id: "j1", criterionKey: "records", tableKey: "journal_profiles", values: { journal: "eLife", journal_key: "elife", roles: "published", source: "pipeline", issn: "2050-084X" } }),
      row({ id: "j2", criterionKey: "records", tableKey: "journal_profiles", values: { journal: "Old Journal", journal_key: "old journal", roles: "published", source: "pipeline" } }),
      row({ id: "j3", criterionKey: "records", tableKey: "journal_profiles", values: { journal: "Kept", journal_key: "kept", roles: "published", source: "pipeline", acceptance_rate: "31" } }),
    ];
    const plan = planProfiles({ rows: [pubs[0]!, ...existing], employer: "" });

    expect(plan.deletes).toEqual(["j2"]);
    expect(plan.writes).toEqual([
      expect.objectContaining({ rowId: "j3", values: expect.objectContaining({ roles: "", acceptance_rate: "31" }) }),
    ]);
  });

  it("creates publisher profiles from journal profiles", () => {
    const existing = [
      row({ id: "j1", criterionKey: "records", tableKey: "journal_profiles", values: { journal: "Cells", journal_key: "cells", roles: "reviewed", source: "user", publisher: "MDPI" } }),
    ];
    const plan = planProfiles({ rows: [reviews[1]!, ...existing], employer: "" });

    expect(plan.writes.filter((w) => w.tableKey === "publisher_profiles").map((w) => w.values)).toEqual([
      expect.objectContaining({ publisher: "MDPI", publisher_key: "mdpi", roles: "journal" }),
    ]);
  });
});
