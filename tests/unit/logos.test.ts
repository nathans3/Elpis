import { afterEach, describe, expect, it, vi } from "vitest";
import { Resvg } from "@resvg/resvg-js";
import { findLogo } from "@/lib/figures/logo-lookup";
import { logoSlots, sameOrganization, USCIS_NAME } from "@/lib/figures/logos";
import { FULL_PETITION, LOGOS } from "../fixtures/full-petition";

const png = new Resvg('<svg xmlns="http://www.w3.org/2000/svg" width="40" height="20"><rect width="40" height="20" fill="#123"/></svg>').render().asPng();

/** A fake Wikipedia: answers the API by title, and serves image bytes. */
function fakeWikipedia(
  pages: Record<string, string | null>,
  options: { errorBody?: boolean; searchTitle?: string; sectionRedirect?: boolean; wikidata?: Record<string, string> } = {},
) {
  return vi.fn(async (input: string | URL) => {
    const url = new URL(String(input));

    if (["upload.wikimedia.org", "thumb.wikimedia.org", "evil.example"].includes(url.hostname)) {
      return new Response(new Uint8Array(png), { headers: { "content-type": "image/png" } });
    }

    if (options.errorBody) {
      return Response.json({ error: { code: "ratelimited" } });
    }

    if (url.hostname === "www.wikidata.org") {
      const item = url.searchParams.get("ids") ?? "";
      const file = options.wikidata?.[item];

      return Response.json({ entities: { [item]: { claims: file ? { P154: [{ mainsnak: { datavalue: { value: file } } }] } : {} } } });
    }

    const title = url.searchParams.get("titles");

    if (url.hostname === "commons.wikimedia.org") {
      return Response.json({ query: { pages: [{ title, imageinfo: [{ thumburl: `https://thumb.wikimedia.org/${title}.png` }] }] } });
    }

    if (title !== null) {
      if (options.sectionRedirect) {
        return Response.json({ query: { redirects: [{ from: title, to: "Parent Society", tofragment: title }], pages: [{ title: "Parent Society", thumbnail: { source: "https://upload.wikimedia.org/p.png" } }] } });
      }

      const thumb = pages[title];
      const item = options.wikidata ? { pageprops: { wikibase_item: "Q1" } } : {};

      return Response.json({ query: { pages: [thumb !== undefined ? { title, ...item, ...(thumb ? { thumbnail: { source: thumb } } : {}) } : { title, missing: true }] } });
    }

    const hit = options.searchTitle;

    return Response.json({ query: { pages: hit ? [{ title: hit, thumbnail: { source: "https://upload.wikimedia.org/x.png" } }] : [] } });
  });
}

describe("which logos the letter shows", () => {
  it("finds every organization the reference shows a logo for", () => {
    const slots = logoSlots(FULL_PETITION.rows, FULL_PETITION.inputs);

    expect(slots.map((slot) => slot.name)).toEqual([
      USCIS_NAME,
      "Journal of Example Cell Biology",
      "Example Reports in Molecular Medicine",
      "EurekAlert!",
      "Genetic Engineering & Biotechnology News",
      "University of Michigan",
    ]);
    expect(slots.find((slot) => slot.key === "uscis")?.current).toBe(LOGOS.uscis);
    expect(slots.find((slot) => slot.name === "Example Reports in Molecular Medicine")?.current).toBe("");
  });

  it("matches names exactly, ignoring only case, punctuation, “the”, “&” and “U.S.”", () => {
    expect(sameOrganization("U.S. Citizenship and Immigration Services", USCIS_NAME)).toBe(true);
    expect(sameOrganization("The Times of India", "Times of India")).toBe(true);
    expect(sameOrganization("Genes & Development", "Genes and Development")).toBe(true);
    expect(sameOrganization("Cells", "Cell")).toBe(false);
    expect(sameOrganization("University of California", "University of California, San Diego")).toBe(false);
  });
});

describe("looking up a logo on Wikipedia", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("uses the lead image of the article with exactly that name", async () => {
    vi.stubGlobal("fetch", fakeWikipedia({ "EurekAlert!": "https://upload.wikimedia.org/eurekalert.png" }));
    const found = await findLogo("EurekAlert!");

    expect(found).toMatchObject({ mime: "image/png", width: 40, height: 20, sourcePage: "https://en.wikipedia.org/wiki/EurekAlert!" });
  });

  it("prefers the organization's logo on Wikidata over the article's lead image", async () => {
    const fetch = fakeWikipedia({ "United States Citizenship and Immigration Services": null }, { wikidata: { Q1: "USCIS logo English.svg" } });
    vi.stubGlobal("fetch", fetch);

    expect(await findLogo(USCIS_NAME)).not.toBeNull();
    expect(fetch.mock.calls.map(([url]) => new URL(String(url)).hostname)).toContain("thumb.wikimedia.org");
  });

  it("does not take a redirect to a section of another organization's article", async () => {
    vi.stubGlobal("fetch", fakeWikipedia({}, { sectionRedirect: true }));

    expect(await findLogo("EurekAlert!")).toBeNull();
  });

  it("accepts a search hit only when its title is the same organization", async () => {
    vi.stubGlobal("fetch", fakeWikipedia({}, { searchTitle: "Cell (journal)" }));
    expect(await findLogo("Cells")).toBeNull();

    vi.stubGlobal("fetch", fakeWikipedia({}, { searchTitle: "Genes and Development" }));
    expect(await findLogo("Genes & Development")).not.toBeNull();
  });

  it("never downloads from outside Wikimedia's image host", async () => {
    vi.stubGlobal("fetch", fakeWikipedia({ "EurekAlert!": "https://evil.example/logo.png" }));

    expect(await findLogo("EurekAlert!")).toBeNull();
  });

  it("reports Wikipedia being unavailable instead of “no match”", async () => {
    vi.stubGlobal("fetch", fakeWikipedia({}, { errorBody: true }));

    await expect(findLogo("EurekAlert!")).rejects.toThrow("wikipedia_ratelimited");
  });
}, 30000);
