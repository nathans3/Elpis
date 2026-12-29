import { describe, expect, it } from "vitest";
import { partStatus } from "@/lib/agents/part-status";
import { getTask } from "@/lib/agents/catalog";
import { humanizeFileName, looksLikeFileName, withExhibitTitles } from "@/lib/exhibits/titles";
import { withArticle } from "@/lib/drafting/templates/part1";
import { en } from "@/lib/i18n/en";
import { AGENT_TASKS } from "@/lib/agents/catalog";
import type { EvidenceItem, EvidenceRow } from "@/lib/types";

const row = (tableKey: string, values: Record<string, string>, evidenceItemIds: string[] = []): EvidenceRow => ({
  id: `${tableKey}-${Math.random().toString(36).slice(2, 8)}`,
  petitionId: "p",
  criterionKey: "records",
  tableKey,
  rowIndex: 0,
  values,
  evidenceItemIds,
});

const item = (id: string, title: string): EvidenceItem =>
  ({
    id,
    petitionId: "p",
    title,
    orderIndex: 0,
    source: "user_upload",
    storagePath: null,
    mimeType: "application/pdf",
    byteSize: 1,
    checksum: null,
    extractionDate: null,
    verificationStatus: "pending",
    scanClean: true,
    criterionKeys: [],
    researchMeta: null,
    deletedAt: null,
  }) as unknown as EvidenceItem;

describe("part badges", () => {
  const journals = getTask("original_contributions", "journals_original")!;
  const media = getTask("original_contributions", "media_novelty")!;
  const publicationsMet = [{ id: "table:publications", satisfied: true }];

  it("a quotation part is not 'Done' until a quotation is verified", () => {
    expect(partStatus(journals, publicationsMet, []).label).toBe("No quotation yet");

    const quote = row("quotes", { subject_type: "journal", kind: "originality", verification: "verified" });
    expect(partStatus(journals, publicationsMet, [quote])).toEqual({ tone: "done", label: "✓ 1 quotation" });

    const unverified = row("quotes", { subject_type: "journal", kind: "originality", verification: "not_found" });
    expect(partStatus(journals, publicationsMet, [unverified]).label).toBe("No quotation yet");
  });

  it("an optional part with nothing entered says so instead of 'Done'", () => {
    const requirements = [{ id: "table:media_coverage", satisfied: true, optionalEmpty: true }];
    expect(partStatus(media, requirements, []).label).toBe("Optional · not started");
    expect(partStatus(media, [{ id: "table:media_coverage", satisfied: true }], []).label).toBe("✓ Done");
  });
});

describe("exhibit titles", () => {
  it("treats raw file names as untitled and humanizes them", () => {
    expect(looksLikeFileName("Postdoctoral-Scholar-appointment-letter")).toBe(true);
    expect(looksLikeFileName("scan_0042.pdf")).toBe(true);
    expect(looksLikeFileName("Employment letter from UCSD")).toBe(false);
    expect(humanizeFileName("Postdoctoral-Scholar-appointment-letter.pdf")).toBe("Postdoctoral Scholar appointment letter");
  });

  it("uses the record's title for a file-named exhibit, and keeps titles the user typed", () => {
    const pub = row("publications", { year: "2020", journal: "Cells", title: "A paper" }, ["e1"]);
    const evidence = [item("e1", "Autophagy-flux-regulates-mitochondrial-q"), item("e2", "My own title"), item("e3", "unlinked_scan")];
    const titled = withExhibitTitles(evidence, { rows: [pub], inputs: { records: { full_name: "Dr. Jane Doe, Ph.D." } } });

    expect(titled[0]!.title).toBe("Dr. Jane Doe Publication #1 - Cells, 2020");
    expect(titled[1]!.title).toBe("My own title");
    expect(titled[2]!.title).toBe("Unlinked scan");
  });
});

describe("wording", () => {
  it("adds an article before an award name only when it has none", () => {
    expect(withArticle("Best Poster Award")).toBe("the Best Poster Award");
    expect(withArticle("a travel grant")).toBe("a travel grant");
    expect(withArticle("The Keystone Prize")).toBe("The Keystone Prize");
  });
});

describe("info tips", () => {
  it("every part of every section has an ⓘ explanation", () => {
    expect(AGENT_TASKS.filter((task) => !en[`help.part.${task.id}`]).map((task) => task.id)).toEqual([]);
  });
});

describe("parts filled through form fields", () => {
  it("counts a part as done when its own inputs are filled", () => {
    const history = getTask("major_significance", "citation_history")!;

    // Citation history is filled by Elpis (OpenAlex): done once it has numbers.
    expect(partStatus(history, [], [], {}).label).toBe("Not run yet");
    expect(partStatus(history, [], [], { openalex_total: "484" }).label).toBe("✓ Found by Elpis");
  });
});
