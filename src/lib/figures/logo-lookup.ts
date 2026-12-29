import "server-only";
import { imageInfo, type ImageInfo } from "./image";
import { sameOrganization } from "./logos";

/**
 * Find an organization's logo on Wikipedia: the lead image of the article
 * whose title (or redirect) is exactly the organization's name. No fuzzy
 * guessing: a near miss returns null and the user uploads the logo instead.
 */

const API = "https://en.wikipedia.org/w/api.php";
const WIKIDATA_API = "https://www.wikidata.org/w/api.php";
const COMMONS_API = "https://commons.wikimedia.org/w/api.php";
/**
 * Wikimedia asks automated clients for a descriptive User-Agent with contact
 * details; set WIKIMEDIA_CONTACT (a URL or mailbox for the app) in production.
 */
const USER_AGENT = `Elpis-petition-builder/1.0 (logo lookup${process.env.WIKIMEDIA_CONTACT ? `; ${process.env.WIKIMEDIA_CONTACT}` : ""})`;
/** Wikimedia rate-limits bursts: keep at least this long between requests. */
const MIN_INTERVAL_MS = 1100;
let lastRequest = 0;

async function politeFetch(url: string | URL, timeoutMs: number): Promise<Response> {
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const wait = lastRequest + MIN_INTERVAL_MS - Date.now();

    if (wait > 0) {
      await new Promise((resolve) => setTimeout(resolve, wait));
    }

    lastRequest = Date.now();
    const response = await fetch(url, { headers: { "User-Agent": USER_AGENT }, cache: "no-store", signal: AbortSignal.timeout(timeoutMs) });

    // Refused for rate: back off once (Retry-After, capped), then give up.
    if (response.status === 429 && attempt === 0) {
      const retryAfter = Math.min(Number(response.headers.get("retry-after")) || 5, 30);
      await new Promise((resolve) => setTimeout(resolve, retryAfter * 1000));
      continue;
    }

    return response;
  }

  throw new Error("wikipedia_rate_limited");
}
const MAX_BYTES = 3 * 1024 * 1024;

export interface FoundLogo extends ImageInfo {
  bytes: Uint8Array;
  /** The Wikipedia article the logo came from. */
  sourcePage: string;
}

interface PageResult {
  title?: string;
  thumbnail?: { source?: string };
  pageprops?: { wikibase_item?: string };
  missing?: boolean;
}

interface ApiResult {
  query?: {
    pages?: Record<string, PageResult> | PageResult[];
    redirects?: { from: string; to: string; tofragment?: string }[];
  };
  entities?: Record<string, { claims?: Record<string, { mainsnak?: { datavalue?: { value?: unknown } } }[]> }>;
}

async function getJson(api: string, params: Record<string, string>): Promise<ApiResult> {
  const url = `${api}?${new URLSearchParams({ format: "json", formatversion: "2", origin: "*", ...params })}`;
  const response = await politeFetch(url, 10_000);

  if (!response.ok) {
    throw new Error(response.status === 429 ? "wikipedia_rate_limited" : `wikipedia_http_${response.status}`);
  }

  // The API can answer a throttled or bad request with 200 and an error body.
  const body = (await response.json().catch(() => null)) as ({ error?: { code?: string } } & ApiResult) | null;

  if (!body || body.error) {
    throw new Error(`wikipedia_${body?.error?.code ?? "bad_response"}`);
  }

  return body;
}

function pagesOf(result: ApiResult): PageResult[] {
  const pages = result.query?.pages ?? [];

  return Array.isArray(pages) ? pages : Object.values(pages);
}

/** Wikimedia's own image hosts (thumbnails moved to thumb.wikimedia.org). */
const IMAGE_HOSTS = new Set(["upload.wikimedia.org", "thumb.wikimedia.org"]);

/**
 * The organization's logo (P154) or, failing that, its seal (P158) on
 * Wikidata, rendered as a PNG thumbnail by Commons. This is the actual logo,
 * unlike an article's lead image, which can be a photo of a building.
 */
async function wikidataLogo(item: string): Promise<string | null> {
  const entity = (await getJson(WIKIDATA_API, { action: "wbgetentities", ids: item, props: "claims" })).entities?.[item];

  for (const property of ["P154", "P158"]) {
    const file = entity?.claims?.[property]?.[0]?.mainsnak?.datavalue?.value;

    if (typeof file === "string" && file) {
      const info = pagesOf(
        await getJson(COMMONS_API, { action: "query", titles: `File:${file}`, prop: "imageinfo", iiprop: "url", iiurlwidth: "600" }),
      )[0] as PageResult & { imageinfo?: { thumburl?: string; url?: string }[] };
      const url = info?.imageinfo?.[0]?.thumburl ?? info?.imageinfo?.[0]?.url;

      if (url) {
        return url;
      }
    }
  }

  return null;
}

export async function findLogo(name: string): Promise<FoundLogo | null> {
  const props = { prop: "pageimages|pageprops", piprop: "thumbnail", pithumbsize: "600", pilicense: "any", ppprop: "wikibase_item", redirects: "1" };
  // 1) The article titled exactly with this name, or a redirect to a whole
  //    article (a redirect to a section, e.g. an outlet run by a society, is
  //    a different organization's article).
  const exact = await getJson(API, { action: "query", titles: name, ...props });
  let page = exact.query?.redirects?.some((redirect) => redirect.tofragment)
    ? undefined
    : pagesOf(exact).find((p) => !p.missing && p.title);

  // 2) Otherwise a search hit, accepted only when its title is the same name.
  if (!page) {
    const hits = pagesOf(await getJson(API, { action: "query", generator: "search", gsrsearch: name, gsrlimit: "3", ...props }));
    page = hits.find((hit) => hit.title && sameOrganization(hit.title, name));
  }

  if (!page?.title) {
    return null;
  }

  const item = page.pageprops?.wikibase_item;
  const source = (item ? await wikidataLogo(item) : null) ?? page.thumbnail?.source;

  if (!source) {
    return null;
  }

  const imageUrl = new URL(source);

  // Only Wikimedia's own image hosts.
  if (imageUrl.protocol !== "https:" || !IMAGE_HOSTS.has(imageUrl.hostname)) {
    return null;
  }

  const response = await politeFetch(imageUrl, 15_000);

  if (!response.ok) {
    return null;
  }

  const bytes = new Uint8Array(await response.arrayBuffer());

  if (bytes.byteLength === 0 || bytes.byteLength > MAX_BYTES) {
    return null;
  }

  const info = imageInfo(bytes);

  return info ? { bytes, ...info, sourcePage: `https://en.wikipedia.org/wiki/${encodeURIComponent(page.title.replace(/ /g, "_"))}` } : null;
}
