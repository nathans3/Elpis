import { afterEach, describe, expect, it } from "vitest";
import { chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { SupabaseClient } from "@supabase/supabase-js";
import { createDemoClient } from "@/lib/demo/store";
import { DEMO_PETITION_ID, DEMO_USER_ID } from "@/lib/demo/constants";
import { listEvidence, listRows, upsertRow } from "@/lib/db/repository";
import { storeGeneratedPdf } from "@/lib/pipeline/store";
import { reportPdf } from "@/lib/research/report-pdf";
import { listPageRequests, pageRequestId, requestPage, resolvePageRequest } from "@/lib/research/page-requests";
import type { PageRequestInput } from "@/lib/research/page-request-types";
import { referenceGroups, referenceProbes } from "@/lib/research/reference-probes";
import { STANDARD_REFERENCES, standardReferenceTag } from "@/lib/references/standard";
import { cachedBrowsers, hideConsentBanners } from "@/lib/pipeline/capture";

const db = createDemoClient() as unknown as SupabaseClient;

async function savedPage(lines: string[]) {
  const bytes = await reportPdf({ title: "Saved page", source: "test", queries: [], retrievedAt: new Date().toISOString(), sections: [{ heading: "Page", lines }] });

  return storeGeneratedPdf(db, {
    petitionId: DEMO_PETITION_ID,
    bytes,
    title: "Saved page",
    criterionKeys: ["pages:saved"],
    researchMeta: { sourceUrl: "https://example.org/", resolvedDomain: "example.org", officialDomainVerified: false, retrievedAt: new Date().toISOString(), quote: "", emphasisPhrase: null, query: null },
  });
}

async function ask(input: Omit<PageRequestInput, "criterion" | "why" | "needs" | "quotes"> & Partial<PageRequestInput>) {
  const full: PageRequestInput = { criterion: "top_of_field", why: "Blocked.", needs: [], quotes: [], ...input };
  await requestPage(db, DEMO_PETITION_ID, full);

  return pageRequestId(full);
}

describe("pages for you to save: institutions, Scimago, references", () => {
  it("files a QS rank from the saved QS page", async () => {
    const quote = "# 21 QS World University Rankings 2026";
    const id = await ask({ kind: "institution_page", title: "Test University: QS page", url: "https://www.topuniversities.com/universities/test", subjectType: "institution", subject: "Test University", subjectKey: "test university", needs: ["qs"], quotes: [{ kind: "qs", quote, emphasis: [] }], extra: { standing: "qs" } });
    const page = await savedPage(["Test University", quote]);

    expect(await resolvePageRequest(db, DEMO_PETITION_ID, DEMO_USER_ID, id, page.id)).toMatchObject({ status: "done" });
    const row = (await listRows(db, DEMO_PETITION_ID)).find((entry) => entry.tableKey === "institutions" && entry.values.institution === "Test University");
    expect(row?.values).toMatchObject({ world_ranking: "#21 (QS World University Rankings 2026)", ranking_evidence: page.id });
  });

  it("files a Carnegie level only when the page states high research activity", async () => {
    const id = await ask({ kind: "institution_page", title: "Test State: Carnegie page", url: "https://carnegieclassifications.acenet.edu/institution/test-state/", subjectType: "institution", subject: "Test State", subjectKey: "test state", needs: ["carnegie"], extra: { standing: "carnegie" } });
    const wrong = await savedPage(["Test State", "Special Focus Four-Year: Arts, Music & Design Schools"]);
    expect((await resolvePageRequest(db, DEMO_PETITION_ID, DEMO_USER_ID, id, wrong.id)).status).toBe("not_found");

    const right = await savedPage(["Test State", "Doctoral Universities – Very high research activity"]);
    expect((await resolvePageRequest(db, DEMO_PETITION_ID, DEMO_USER_ID, id, right.id)).status).toBe("done");
    const row = (await listRows(db, DEMO_PETITION_ID)).find((entry) => entry.tableKey === "institutions" && entry.values.institution === "Test State");
    expect(row?.values).toMatchObject({ carnegie: "Very High Research Activity", carnegie_evidence: right.id });
  });

  it("files the printed Scimago page when it shows the journal and the list size", async () => {
    const ranking = await upsertRow(db, {
      petitionId: DEMO_PETITION_ID,
      criterionKey: "authorship",
      tableKey: "journal_rankings",
      rowIndex: 90,
      values: { journal: "Test Journal of Biology", category: "Cell Biology", year: "2024", rank: "17", total: "1017", status: "needs_printout", candidates: JSON.stringify([{ category: "Cell Biology", rank: 17, total: 1017 }]) },
      evidenceItemIds: [],
    });
    const id = await ask({ kind: "scimago_page", title: "Scimago page", url: "https://www.scimagojr.com/journalrank.php?category=1307", subjectType: "journal", subject: "Test Journal of Biology", subjectKey: "test journal of biology", extra: { ranking_row_id: ranking.id, total: "1017", category: "Cell Biology" } });
    const page = await savedPage(["17 Test Journal of Biology journal Q1", "Showing 1 to 50 of 1,017 entries"]);

    expect((await resolvePageRequest(db, DEMO_PETITION_ID, DEMO_USER_ID, id, page.id)).status).toBe("done");
    const saved = (await listRows(db, DEMO_PETITION_ID)).find((entry) => entry.id === ranking.id);
    expect(saved?.values.status).toBe("ok");
    expect(saved?.evidenceItemIds).toEqual([page.id]);
  });

  it("closes a Scimago export request once the ranking panel has filed the row", async () => {
    const ranking = await upsertRow(db, { petitionId: DEMO_PETITION_ID, criterionKey: "authorship", tableKey: "journal_rankings", rowIndex: 91, values: { journal: "Blocked Journal", status: "blocked" }, evidenceItemIds: [] });
    const id = await ask({ kind: "scimago_export", title: "Scimago export", url: "https://www.scimagojr.com/journalsearch.php?q=blocked", subjectType: "journal", subject: "Blocked Journal", subjectKey: "blocked journal", extra: { ranking_row_id: ranking.id } });

    expect((await listPageRequests(db, DEMO_PETITION_ID)).find((request) => request.id === id)?.status).toBe("open");
    await upsertRow(db, { rowId: ranking.id, petitionId: DEMO_PETITION_ID, criterionKey: "authorship", tableKey: "journal_rankings", rowIndex: 91, values: { journal: "Blocked Journal", status: "ok", rank: "3", total: "200", category: "Immunology" }, evidenceItemIds: [] });
    expect((await listPageRequests(db, DEMO_PETITION_ID)).find((request) => request.id === id)?.status).toBe("done");
  });

  it("tags a saved standard reference once its quoted passages are on the page", async () => {
    const group = referenceGroups(STANDARD_REFERENCES).find((entry) => entry.references.length === 1)!;
    const reference = group.references[0]!;
    const id = await ask({ kind: "reference_page", criterion: "records", title: reference.title, url: group.url, subjectType: "reference", subject: reference.title, subjectKey: group.url, extra: { reference_ids: reference.id } });
    const page = await savedPage(referenceProbes([reference]));

    expect((await resolvePageRequest(db, DEMO_PETITION_ID, DEMO_USER_ID, id, page.id)).status).toBe("done");
    const item = (await listEvidence(db, DEMO_PETITION_ID)).find((entry) => entry.id === page.id);
    expect(item?.criterionKeys).toContain(standardReferenceTag(reference.id));
  });
});

describe("standard reference probes", () => {
  it("prints each source page once and checks verbatim passages only", () => {
    const groups = referenceGroups(STANDARD_REFERENCES);

    expect(new Set(groups.map((group) => group.url)).size).toBe(groups.length);
    expect(groups.find((group) => group.url.endsWith("chapter-2"))!.references.length).toBeGreaterThan(1);

    for (const group of groups) {
      const probes = referenceProbes(group.references);
      const texts = group.references.flatMap((reference) => reference.quotes.map((quote) => quote.text));

      for (const probe of probes) {
        expect(probe).not.toMatch(/…|\[[A-Za-z]\]/);
        expect(texts.some((text) => text.includes(probe))).toBe(true);
      }
    }
  });
});

describe("browser auto-detect", () => {
  const original = process.env.PLAYWRIGHT_BROWSERS_PATH;
  let root = "";

  afterEach(() => {
    process.env.PLAYWRIGHT_BROWSERS_PATH = original;
    if (root) rmSync(root, { recursive: true, force: true });
  });

  it("finds a headless shell in PLAYWRIGHT_BROWSERS_PATH, newest first", () => {
    root = mkdtempSync(join(tmpdir(), "elpis-pw-"));
    const binary = (version: number) => {
      const dir = join(root, `chromium_headless_shell-${version}`, "chrome-headless-shell-linux64");
      mkdirSync(dir, { recursive: true });
      writeFileSync(join(dir, "chrome-headless-shell"), "");
      chmodSync(join(dir, "chrome-headless-shell"), 0o755);

      return join(dir, "chrome-headless-shell");
    };
    const older = binary(1100);
    const newer = binary(1200);
    mkdirSync(join(root, "ffmpeg-1011"));
    process.env.PLAYWRIGHT_BROWSERS_PATH = root;

    const found = cachedBrowsers();
    expect(found.slice(0, 2)).toEqual([newer, older]);
  });
});

const browser = cachedBrowsers()[0];

describe("cookie banners", () => {
  it.skipIf(!browser)("hides consent banners before printing, and nothing else", async () => {
    const { chromium } = await import("playwright-core");
    const instance = await chromium.launch({ executablePath: browser!, headless: true });

    try {
      const page = await instance.newPage();
      await page.setContent(`
        <main><p id="body">Journal publishes only original research.</p><p>We use cookies on the menu page.</p></main>
        <div id="onetrust-banner-sdk">We use cookies. Accept all</div>
        <div id="floating" style="position:fixed;bottom:0">This site uses cookies to improve your experience. Manage consent</div>
        <div id="nav" style="position:fixed;top:0">Journal home · Submit</div>`);
      const hidden = await page.evaluate(hideConsentBanners);
      const visible = async (selector: string) => page.locator(selector).isVisible();

      expect(hidden).toBeGreaterThanOrEqual(2);
      expect(await visible("#onetrust-banner-sdk")).toBe(false);
      expect(await visible("#floating")).toBe(false);
      expect(await visible("#body")).toBe(true);
      expect(await visible("#nav")).toBe(true);
    } finally {
      await instance.close();
    }
  }, 30_000);
});
