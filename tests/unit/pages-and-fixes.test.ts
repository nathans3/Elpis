import { describe, expect, it } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { DraftBlock, EvidenceRow } from "@/lib/types";
import { groupRowsByTable, type DraftInput } from "@/lib/drafting/context";
import { createDemoClient } from "@/lib/demo/store";
import { DEMO_PETITION_ID, DEMO_USER_ID } from "@/lib/demo/constants";
import { createPetition, listRows } from "@/lib/db/repository";
import { storeGeneratedPdf } from "@/lib/pipeline/store";
import { reportPdf } from "@/lib/research/report-pdf";
import { listPageRequests, pageRequestId, requestPage, resolvePageRequest } from "@/lib/research/page-requests";
import { reuseVerifiedQuotes } from "@/lib/research/shared-pages";
import { checkOpenAlexBudget, OpenAlexBudgetError } from "@/lib/research/openalex";
import { cleanJournalTitle } from "@/lib/pipeline/journal-name";
import { publicationIndex } from "@/lib/pipeline/views";
import { fcrBlocks, MAX_FCR_EXAMPLES, nobelComparisonBlocks } from "@/lib/drafting/templates/significance";
import { resolveApplicantRecord, toApplicantProfile } from "@/lib/records/profile";
import { row } from "../helpers/factories";

const db = createDemoClient() as unknown as SupabaseClient;

async function savedPage(petitionId: string, lines: string[]) {
  const bytes = await reportPdf({ title: "Saved page", source: "test", queries: [], retrievedAt: new Date().toISOString(), sections: [{ heading: "Page", lines }] });

  return storeGeneratedPdf(db, {
    petitionId,
    bytes,
    title: "About Test Journal",
    criterionKeys: ["records"],
    researchMeta: { sourceUrl: "https://example.org/about", resolvedDomain: "example.org", officialDomainVerified: true, retrievedAt: new Date().toISOString(), quote: "", emphasisPhrase: null, query: null },
  });
}

const SENTENCE = "Test Journal publishes only original research that has not been published elsewhere.";

describe("OpenAlex budget", () => {
  it("stops at the first 'budget used up' answer instead of retrying", async () => {
    const exhausted = new Response('{"error":"Rate limit exceeded","message":"Insufficient budget."}', { status: 429 });

    await expect(checkOpenAlexBudget(exhausted)).rejects.toBeInstanceOf(OpenAlexBudgetError);
    await expect(checkOpenAlexBudget(new Response("{}", { status: 200 }))).resolves.toBeUndefined();
    expect(new OpenAlexBudgetError().message).toMatch(/OPENALEX_API_KEY/);
  });
});

describe("journal names", () => {
  it("keeps the qualifier out of the name even when it contains ' : '", () => {
    expect(cleanJournalTitle("Journal of immunology (Baltimore, Md. : 1950)")).toBe("Journal of Immunology");
    expect(cleanJournalTitle("Cells (Basel, Switzerland)")).toBe("Cells");
    expect(cleanJournalTitle("The Journal of neuroscience : the official journal of the Society for Neuroscience")).toBe("Journal of Neuroscience");
  });

  it("cleans names saved before the fix", () => {
    const pub = row({ id: "p1", criterionKey: "authorship", tableKey: "publications", values: { journal: "Journal of Immunology (Baltimore, Md", year: "2022", title: "T" } });

    expect(publicationIndex([pub]).get("p1")!.journal).toBe("Journal of Immunology");
  });
});

describe("pages for you to save", () => {
  it("files the expected sentence from the PDF the user saved", async () => {
    const input = {
      kind: "quote_page" as const,
      criterion: "original_contributions",
      title: "About page of Test Journal",
      url: "https://example.org/about",
      why: "The site blocks automated access.",
      subjectType: "journal",
      subject: "Test Journal",
      subjectKey: "test journal",
      needs: ["originality"],
      quotes: [{ kind: "originality", quote: SENTENCE, emphasis: ["only original research"] }],
    };

    await requestPage(db, DEMO_PETITION_ID, input);
    const id = pageRequestId(input);
    expect((await listPageRequests(db, DEMO_PETITION_ID)).find((request) => request.id === id)?.status).toBe("open");

    // A PDF of the wrong page: nothing is filed and the request stays to do.
    const wrong = await savedPage(DEMO_PETITION_ID, ["A different page about something else entirely."]);
    expect((await resolvePageRequest(db, DEMO_PETITION_ID, DEMO_USER_ID, id, wrong.id)).status).toBe("not_found");

    const right = await savedPage(DEMO_PETITION_ID, [SENTENCE]);
    const result = await resolvePageRequest(db, DEMO_PETITION_ID, DEMO_USER_ID, id, right.id);
    expect(result).toMatchObject({ status: "done", filed: ["originality"] });

    const quote = (await listRows(db, DEMO_PETITION_ID)).find((entry) => entry.tableKey === "quotes" && entry.values.subject === "Test Journal" && entry.values.source_evidence === right.id);
    expect(quote?.values.verification).toBe("verified");

    // Done stays done when the job asks again.
    await requestPage(db, DEMO_PETITION_ID, input);
    expect((await listPageRequests(db, DEMO_PETITION_ID)).find((request) => request.id === id)?.status).toBe("done");
  });

  it("reuses a verified page in the user's other petition instead of asking again", async () => {
    const other = await createPetition(db, DEMO_USER_ID, "Second petition", "en");
    const reused = await reuseVerifiedQuotes(db, other.id, DEMO_USER_ID, { type: "journal", key: "test journal", name: "Test Journal" }, ["originality", "about"]);

    expect(reused).toEqual(["originality"]);
    const copied = (await listRows(db, other.id)).find((entry) => entry.tableKey === "quotes" && entry.values.subject_key === "test journal");
    expect(copied?.values).toMatchObject({ kind: "originality", verification: "verified", source: "reused" });
  });
});

const text = (blocks: DraftBlock[]) => blocks.map((block) => (block.kind === "paragraph" || block.kind === "heading" ? ("runs" in block ? block.runs.map((run) => run.text).join("") : block.text) : block.kind === "bullets" ? block.items.map((item) => item.map((run) => run.text).join("")).join("\n") : "")).join("\n");

function input(rows: EvidenceRow[], inputs: Record<string, string> = {}): DraftInput {
  return { criterionKey: "major_significance", profile: toApplicantProfile(resolveApplicantRecord({ records: { full_name: "Test Persona", field_of_expertise: "cell biology" } })), inputs, rowsByTable: groupRowsByTable(rows), evidence: [] };
}

describe("drafting fixes", () => {
  it("quotes at most three FCR acclaim sentences (the table lists every paper)", () => {
    const rows = Array.from({ length: 6 }, (_, index) => [
      row({ id: `p${index}`, criterionKey: "authorship", tableKey: "publications", rowIndex: index, values: { year: "2020", journal: `J${index}`, title: "T", pmid: String(1000 + index) }, evidenceItemIds: [`ev-p${index}`] }),
      row({
        criterionKey: "authorship",
        tableKey: "publication_metrics",
        values: { pub_row_id: `p${index}`, fcr: String(10 - index), fcr_acclaim: "highly cited", fcr_evidence: `ev-d${index}`, fcr_quote: "this publication is highly cited", fcr_quote_verification: "verified" },
      }),
    ]).flat();
    const body = text(fcrBlocks(input(rows)));

    expect((body.match(/received the following acclaim/g) ?? []).length).toBe(MAX_FCR_EXAMPLES);
  });

  it("Nobel: neutral RCR wording when mine is not higher, and no unsourced premise", () => {
    const pub = row({ id: "p1", criterionKey: "authorship", tableKey: "publications", values: { year: "2021", journal: "Cell Reports", title: "T", pmid: "1" }, evidenceItemIds: ["ev-p1"] });
    const laureates = [80, 70, 60].map((citations, index) =>
      row({ criterionKey: "major_significance", tableKey: "nobel_papers", values: { laureate: `L${index}`, pmid: String(10 + index), journal: "J", citations: String(citations), rcr: "4.0", source: "elpis" } }),
    );
    const body = text(
      nobelComparisonBlocks(
        input([pub, ...laureates], { nobel_year: "2021", nobel_field: "cell biology", nobel_my_pub_row_id: "p1", nobel_my_citations: "88", nobel_my_rcr: "3.67", nobel_citations_evidence: "ev-c", nobel_rcr_evidence: "ev-r" }),
      ),
    );

    expect(body).toContain("like the papers authored by Nobel laureates, my paper has higher citation impact");
    expect(body).toContain("My paper’s RCR of 3.67 is comparable to the average RCR of 4.00");
    expect(body).not.toContain("compared to the papers authored by Nobel laureates");
    expect(body).not.toContain("Nobel laureates tend to be more highly cited");
  });
});
