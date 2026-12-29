import { afterEach, describe, expect, it, vi } from "vitest";
import { planMetrics } from "@/lib/metrics/plan";
import { fetchIcite, fetchSemanticScholar } from "@/lib/metrics/providers";
import { row } from "../helpers/factories";

const pub = (id: string, pmid: string) =>
  row({ id, criterionKey: "authorship", tableKey: "publications", values: { pmid, year: "2010", journal: "J", title: "T" } });

const icite = new Map([
  ["19000101", { pmid: "19000101", rcr: 1.7005533, citations: 58, journal: "Antimicrob Agents Chemother", year: 2010 }],
  ["20190135", { pmid: "20190135", rcr: 0.9987, citations: 52, journal: "J Immunol", year: 2010 }],
]);
const s2 = new Map([["19000101", { pmid: "19000101", influential: 2, citations: 79 }]]);

describe("metrics planning", () => {
  it("creates one metrics row per publication with iCite and Semantic Scholar values", () => {
    const plan = planMetrics({
      publications: [pub("p1", "19000101"), pub("p2", "")],
      metricRows: [],
      nobelRows: [],
      icite,
      s2,
      today: "2026-11-10",
    });

    expect(plan.writes.map((w) => w.values)).toEqual([
      expect.objectContaining({ pub_row_id: "p1", rcr: "1.70", citations: "58", influential: "2", metrics_as_of: "2026-11-10" }),
      expect.objectContaining({ pub_row_id: "p2" }),
    ]);
    expect(plan.writes[1]!.values.rcr).toBeUndefined();
  });

  it("never changes locked rows or FCR, keeps values when a service is down, removes orphans", () => {
    const locked = row({ id: "m1", criterionKey: "authorship", tableKey: "publication_metrics", values: { pub_row_id: "p1", rcr: "1.50", locked: "yes" } });
    const withFcr = row({ id: "m2", criterionKey: "authorship", tableKey: "publication_metrics", values: { pub_row_id: "p2", rcr: "0.50", fcr: "3.1", fcr_acclaim: "highly cited" } });
    const orphan = row({ id: "m3", criterionKey: "authorship", tableKey: "publication_metrics", values: { pub_row_id: "gone" } });
    const plan = planMetrics({
      publications: [pub("p1", "19000101"), pub("p2", "19000101")],
      metricRows: [locked, withFcr, orphan],
      nobelRows: [],
      icite: null,
      s2: null,
      today: "2026-11-10",
    });

    expect(plan.deletes).toEqual(["m3"]);
    expect(plan.writes).toEqual([]);
  });

  it("fills Nobel papers from iCite unless locked", () => {
    const nobel = row({ id: "n1", criterionKey: "major_significance", tableKey: "nobel_papers", values: { laureate: "Bruce A. Beutler", pmid: "20190135" } });
    const lockedNobel = row({ id: "n2", criterionKey: "major_significance", tableKey: "nobel_papers", values: { laureate: "X", pmid: "20190135", citations: "1", locked: "yes" } });
    const plan = planMetrics({ publications: [], metricRows: [], nobelRows: [nobel, lockedNobel], icite, s2, today: "2026-11-10" });

    expect(plan.writes).toEqual([
      { rowId: "n1", tableKey: "nobel_papers", values: expect.objectContaining({ citations: "52", rcr: "1.00", journal: "J Immunol" }) },
    ]);
  });
});

describe("metrics providers", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("parses iCite responses", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        new Response(
          JSON.stringify({
            data: [{ pmid: 19000101, year: 2010, journal: "Antimicrob Agents Chemother", citation_count: 58, relative_citation_ratio: 1.70055 }],
          }),
        ),
      ),
    );
    const result = await fetchIcite(["19000101", "bad"]);

    expect(result.get("19000101")).toEqual({ pmid: "19000101", rcr: 1.70055, citations: 58, journal: "Antimicrob Agents Chemother", year: 2010 });
  });

  it("parses Semantic Scholar batch responses, skipping unknown papers", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        new Response(
          JSON.stringify([
            { externalIds: { PubMed: "19000101" }, citationCount: 79, influentialCitationCount: 2 },
            null,
          ]),
        ),
      ),
    );
    const result = await fetchSemanticScholar(["19000101", "11111111"]);

    expect(result.get("19000101")).toEqual({ pmid: "19000101", influential: 2, citations: 79 });
    expect(result.has("11111111")).toBe(false);
  });

  it("throws when the service is unreachable so values are kept", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("nope", { status: 404 })));

    await expect(fetchIcite(["19000101"])).rejects.toThrow("metrics_http_404");
  });
});
