import { describe, expect, it } from "vitest";
import {
  buildExhibitMap,
  formatExhibitLabel,
  reorderEvidence,
  resolveCitation,
  resolveRuns,
} from "@/lib/exhibits/engine";
import { evidence } from "../helpers/factories";

describe("formatExhibitLabel", () => {
  it("formats a single exhibit", () => {
    expect(formatExhibitLabel([5])).toBe("Exhibit 5");
  });

  it("collapses a consecutive run into a range", () => {
    expect(formatExhibitLabel([5, 6, 7])).toBe("Exhibits 5-7");
  });

  it("lists a pair without a range", () => {
    expect(formatExhibitLabel([5, 6])).toBe("Exhibits 5, 6");
  });

  it("mixes ranges and gaps (pairs stay comma-separated, 3+ collapse)", () => {
    expect(formatExhibitLabel([5, 6, 7, 9, 11, 12, 13])).toBe(
      "Exhibits 5-7, 9, 11-13",
    );
  });

  it("dedupes and sorts", () => {
    expect(formatExhibitLabel([7, 5, 5, 6])).toBe("Exhibits 5-7");
  });
});

describe("buildExhibitMap", () => {
  it("numbers active evidence by order index and excludes deleted", () => {
    const items = [
      evidence({ id: "a", orderIndex: 2 }),
      evidence({ id: "b", orderIndex: 0 }),
      evidence({ id: "c", orderIndex: 1, deletedAt: "2024-01-01" }),
    ];
    const map = buildExhibitMap(items);

    expect(map.ordered.map((e) => [e.evidenceItemId, e.number])).toEqual([
      ["b", 1],
      ["a", 2],
    ]);
    expect(map.byId.has("c")).toBe(false);
  });

  it("renumbers after a deletion", () => {
    const items = [
      evidence({ id: "a", orderIndex: 0 }),
      evidence({ id: "b", orderIndex: 1 }),
      evidence({ id: "c", orderIndex: 2 }),
    ];

    const before = buildExhibitMap(items);
    expect(before.byId.get("c")?.number).toBe(3);

    items[1]!.deletedAt = "2024-01-01";
    const after = buildExhibitMap(items);
    expect(after.byId.get("c")?.number).toBe(2);
  });
});

describe("resolveCitation", () => {
  it("reports unresolved ids", () => {
    const map = buildExhibitMap([evidence({ id: "a", orderIndex: 0 })]);
    const result = resolveCitation(["a", "missing"], map);

    expect(result.label).toBe("Exhibit 1");
    expect(result.unresolvedIds).toEqual(["missing"]);
  });
});

describe("resolveRuns", () => {
  it("replaces exhibit placeholders with resolved labels", () => {
    const map = buildExhibitMap([
      evidence({ id: "a", orderIndex: 0 }),
      evidence({ id: "b", orderIndex: 1 }),
    ]);
    const { runs, unresolvedIds } = resolveRuns(
      [{ text: "See ", exhibitRef: undefined }, { text: "", exhibitRef: ["a", "b"] }],
      map,
    );

    expect(runs[1]!.text).toBe("Exhibits 1, 2");
    expect(unresolvedIds).toEqual([]);
  });
});

describe("reorderEvidence", () => {
  it("moves an item and compacts indices", () => {
    const items = [
      evidence({ id: "a", orderIndex: 0 }),
      evidence({ id: "b", orderIndex: 1 }),
      evidence({ id: "c", orderIndex: 2 }),
    ];
    const updates = reorderEvidence(items, "c", 0);

    expect(updates).toEqual([
      { id: "c", orderIndex: 0 },
      { id: "a", orderIndex: 1 },
      { id: "b", orderIndex: 2 },
    ]);
  });
});
