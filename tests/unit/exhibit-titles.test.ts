import { describe, expect, it } from "vitest";
import { suggestExhibitTitles } from "@/lib/exhibits/titles";
import { evidence, row } from "../helpers/factories";
import { FULL_PETITION } from "../fixtures/full-petition";

const titles = suggestExhibitTitles(FULL_PETITION);
const t = (id: string) => titles.get(id);

describe("suggested exhibit titles (reference style)", () => {
  it("names the core documents after the petitioner", () => {
    expect(t("employment")).toBe("Dr. Avery Lindqvist’s Employment Letter");
    expect(t("degree")).toBe("Dr. Avery Lindqvist’s Ph.D. Certificate");
    expect(t("cv")).toBe("Dr. Avery Lindqvist’s CV");
    expect(t("decision")).toBe("Previous decision by USCIS on Dr. Avery Lindqvist’s EB-1A petition");
  });

  it("numbers publications by Pub No. and repeated reviews like the reference", () => {
    expect(t("pub13")).toBe("Dr. Avery Lindqvist Publication #13 - Nature communications, 2021");
    expect(t("rev1")).toBe("PeerJ, Manuscript Review, Thanks, 2020");
    expect(t("rev2")).toBe("PeerJ (2), Manuscript Review, Thanks, 2020");
    expect(t("rev10")).toBe("Archives of Microbiology, Manuscript Review, Thanks, 2022");
    expect(t("rev11")).toBe("Archives of Microbiology (2), Manuscript Review, Thanks, 2022");
  });

  it("describes quotation sources, media, metrics and rankings", () => {
    expect(t("orig1")).toBe("About Journal of Experimental Medicine");
    expect(t("mdpi-criteria")).toBe("Criteria for selection of reviewers - MDPI");
    expect(t("news1")).toBe("Nature communications (2021) - News Outlet - EurekAlert!");
    expect(t("about-eurekalert")).toBe("About EurekAlert!");
    expect(t("altmetric13")).toBe("12 News outlets discussed my paper published in Nature communications (2021)");
    expect(t("citing1")).toBe("Norwegian researchers used my research findings to support their experimental results");
    expect(t("fcr12")).toBe("My publication in Cell Reports is Extremely highly cited (2021)");
    expect(t("carnegie-peer1")).toBe("Dartmouth College - Very High Research Activity");
    expect(t("qs-peer6")).toBe("The University of Queensland - #25 (QS World University Ranking)");
    expect(t("acc-autophagy")).toBe("Acceptance rate of Autophagy is 31%");
    expect(t("niw")).toBe("USCIS has approved Dr. Avery Lindqvist’s NIW petition");
  });

  it("keeps the standard references' own titles", () => {
    expect(t("ref-uscis_pm_final_merits")).toBe("USCIS Policy Manual -- EB1A, Final Merits Determination");
  });

  it("gives every cited document a unique title and leaves uncited ones alone", () => {
    const values = [...titles.values()];

    expect(new Set(values.map((v) => v.toLowerCase())).size).toBe(values.length);
    expect(titles.has("unused-draft")).toBe(false);
    expect(titles.size).toBe(FULL_PETITION.evidence.length - 1);
  });

  it("never suggests a title for deleted evidence", () => {
    const deleted = evidence({ id: "e1", title: "x", deletedAt: "2026-01-01T00:00:00Z" });
    const result = suggestExhibitTitles({
      rows: [row({ criterionKey: "authorship", tableKey: "publications", values: { year: "2020", journal: "J", title: "T" }, evidenceItemIds: ["e1"] })],
      inputs: { records: { full_name: "Jane Doe" } },
      evidence: [deleted],
    });

    expect(result.size).toBe(0);
  });
});

describe("suggested exhibit titles without a name", () => {
  const rows = [row({ id: "p1", criterionKey: "authorship", tableKey: "publications", values: { year: "2021", journal: "eLife", title: "T" }, evidenceItemIds: ["e1"] })];
  const items = [evidence({ id: "e1", title: "upload.pdf" }), evidence({ id: "e2", title: "letter.pdf" })];

  it("uses the account profile name when Your record has none", () => {
    const result = suggestExhibitTitles({ rows, inputs: { records: { cv: "e2" } }, evidence: items, userProfile: { fullName: "Dr. Maya Chen" } });

    expect(result.get("e1")).toBe("Dr. Maya Chen Publication #1 - eLife, 2021");
    expect(result.get("e2")).toBe("Dr. Maya Chen’s CV");
  });

  it("reads naturally with no name at all", () => {
    const result = suggestExhibitTitles({ rows, inputs: { records: { cv: "e2" } }, evidence: items });

    expect(result.get("e1")).toBe("Publication #1 - eLife, 2021");
    expect(result.get("e2")).toBe("CV");
  });
});
