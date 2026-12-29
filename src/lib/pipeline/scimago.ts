import { decodeEntities, normalizeIssn, normalizeText, squash, stripTags } from "./text";

/**
 * Scimago Journal Rank (SJR) helpers.
 *
 * The ranking is computed from Scimago's own category ranking list: the
 * journal's position in the list and the number of journals in it. The
 * percentage is rank / total x 100. Only categories the journal actually
 * belongs to are ever used, and the year and category are always recorded.
 *
 * Scimago sits behind a bot-protection challenge. Elpis never tries to get
 * around it: an automated request that is challenged is reported as
 * "blocked", and the user downloads the list and prints the page themselves
 * (the CSV is then parsed here exactly the same way).
 */

export const SCIMAGO_ORIGIN = "https://www.scimagojr.com";

export function journalSearchUrl(query: { issn?: string; name?: string }): string {
  const issn = normalizeIssn(query.issn ?? "");

  if (issn) {
    return `${SCIMAGO_ORIGIN}/journalsearch.php?q=${issn}&tip=iss`;
  }

  return `${SCIMAGO_ORIGIN}/journalsearch.php?q=${encodeURIComponent(query.name ?? "")}`;
}

export function categoryRankingUrl(
  categoryId: string,
  options: { year?: string; page?: number; export?: boolean } = {},
): string {
  const params = new URLSearchParams({ category: categoryId, type: "j" });

  if (options.year) {
    params.set("year", options.year);
  }

  if (options.page && options.page > 1) {
    params.set("page", String(options.page));
  }

  if (options.export) {
    params.set("out", "xls");
  }

  return `${SCIMAGO_ORIGIN}/journalrank.php?${params.toString()}`;
}

/** Scimago lists 50 journals per page. */
export const SCIMAGO_PAGE_SIZE = 50;

export function pageForRank(rank: number): number {
  return Math.max(1, Math.ceil(rank / SCIMAGO_PAGE_SIZE));
}

// --- Export (CSV) parsing ---------------------------------------------------

export interface ScimagoListRow {
  rank: number;
  title: string;
  type: string;
  issns: string[];
  categories: string[];
  country: string;
}

export interface ScimagoList {
  year: string;
  rows: ScimagoListRow[];
  /** Category shared by every journal in the list, when unambiguous. */
  inferredCategory: string | null;
  warnings: ScimagoListWarning[];
}

export type ScimagoListWarning =
  | "mixed_source_types"
  | "single_country"
  | "rank_sequence_gap"
  | "no_year";

/** Minimal RFC-4180 style parser (quotes, escaped quotes, CRLF). */
export function parseDelimited(text: string, delimiter: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let inQuotes = false;

  for (let i = 0; i < text.length; i += 1) {
    const char = text[i]!;

    if (inQuotes) {
      if (char === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        field += char;
      }

      continue;
    }

    if (char === '"') {
      inQuotes = true;
    } else if (char === delimiter) {
      row.push(field);
      field = "";
    } else if (char === "\n" || char === "\r") {
      if (char === "\r" && text[i + 1] === "\n") {
        i += 1;
      }

      row.push(field);
      rows.push(row);
      row = [];
      field = "";
    } else {
      field += char;
    }
  }

  if (field.length > 0 || row.length > 0) {
    row.push(field);
    rows.push(row);
  }

  return rows.filter((cells) => cells.some((cell) => cell.trim().length > 0));
}

/** "Cell Biology (Q1)" -> "Cell Biology". */
export function stripQuartile(category: string): string {
  return squash(category.replace(/\s*\(Q[1-4]\)\s*$/i, ""));
}

function columnIndex(header: string[], pattern: RegExp): number {
  return header.findIndex((cell) => pattern.test(cell.trim()));
}

/**
 * Parse a Scimago category ranking export ("Download data"). Throws with a
 * user-facing code when the file is not a Scimago ranking list.
 */
export function parseScimagoExport(text: string): ScimagoList {
  const clean = text.replace(/^﻿/, "");
  const firstLine = clean.split(/\r?\n/, 1)[0] ?? "";
  const delimiter = firstLine.split(";").length >= firstLine.split(",").length ? ";" : ",";
  const table = parseDelimited(clean, delimiter);
  const header = table[0] ?? [];

  const rankCol = columnIndex(header, /^rank$/i);
  const titleCol = columnIndex(header, /^title$/i);
  const issnCol = columnIndex(header, /^issn$/i);
  const typeCol = columnIndex(header, /^type$/i);
  const categoriesCol = columnIndex(header, /^categories$/i);
  const countryCol = columnIndex(header, /^country$/i);

  if (rankCol === -1 || titleCol === -1 || issnCol === -1) {
    throw new Error("not_scimago_export");
  }

  const yearMatch = header.join(" ").match(/\((\d{4})\)/);
  const warnings: ScimagoListWarning[] = [];
  const rows: ScimagoListRow[] = [];

  for (const cells of table.slice(1)) {
    const rank = Number((cells[rankCol] ?? "").trim());

    if (!Number.isInteger(rank) || rank < 1) {
      continue;
    }

    rows.push({
      rank,
      title: squash(cells[titleCol] ?? ""),
      type: squash(typeCol >= 0 ? cells[typeCol] ?? "" : ""),
      issns: (cells[issnCol] ?? "")
        .split(/[,\s]+/)
        .map(normalizeIssn)
        .filter(Boolean),
      categories:
        categoriesCol >= 0
          ? (cells[categoriesCol] ?? "")
              .split(";")
              .map(stripQuartile)
              .filter(Boolean)
          : [],
      country: squash(countryCol >= 0 ? cells[countryCol] ?? "" : ""),
    });
  }

  if (rows.length === 0) {
    throw new Error("empty_scimago_export");
  }

  rows.sort((a, b) => a.rank - b.rank);

  if (rows.some((row, index) => row.rank !== index + 1)) {
    warnings.push("rank_sequence_gap");
  }

  const types = new Set(rows.map((row) => row.type.toLowerCase()).filter(Boolean));

  if (types.size > 1) {
    warnings.push("mixed_source_types");
  }

  const countries = new Set(rows.map((row) => row.country).filter(Boolean));

  // A category list spans many countries; one country means the list was
  // filtered by country/region and is NOT the category-wide ranking.
  if (rows.length > 5 && countries.size === 1) {
    warnings.push("single_country");
  }

  if (!yearMatch) {
    warnings.push("no_year");
  }

  return {
    year: yearMatch?.[1] ?? "",
    rows,
    inferredCategory: inferCategory(rows),
    warnings,
  };
}

/** The one category every journal in the list belongs to, if exactly one. */
function inferCategory(rows: ScimagoListRow[]): string | null {
  if (rows.length === 0 || rows.some((row) => row.categories.length === 0)) {
    return null;
  }

  let shared = new Set(rows[0]!.categories);

  for (const row of rows.slice(1)) {
    const next = new Set(row.categories);
    shared = new Set([...shared].filter((category) => next.has(category)));
  }

  return shared.size === 1 ? [...shared][0]! : null;
}

export interface ListPosition {
  rank: number;
  total: number;
  title: string;
}

/**
 * Locate a journal in a ranking list: by ISSN (any of print, electronic,
 * linking), or — only when no ISSN is known — by exact normalized title.
 */
export function findInList(
  list: ScimagoList,
  journal: { issns: string[]; name: string },
): ListPosition | null {
  const issns = new Set(journal.issns.map(normalizeIssn).filter(Boolean));
  const total = list.rows.length;

  if (issns.size > 0) {
    const row = list.rows.find((entry) => entry.issns.some((issn) => issns.has(issn)));

    return row ? { rank: row.rank, total, title: row.title } : null;
  }

  const wanted = normalizeText(journal.name).replace(/^the /, "");
  const matches = list.rows.filter(
    (entry) => normalizeText(entry.title).replace(/^the /, "") === wanted,
  );

  return matches.length === 1
    ? { rank: matches[0]!.rank, total, title: matches[0]!.title }
    : null;
}

// --- Best ranking selection -------------------------------------------------

export interface RankingCandidate {
  category: string;
  categoryId?: string;
  area?: string;
  year: string;
  rank: number;
  total: number;
  /** "auto" | "csv" | "manual" */
  method: string;
  url?: string;
  /** Journal title exactly as Scimago lists it (used to verify the printout). */
  listTitle?: string;
  /** Printed ranking page for this category, once attached. */
  evidenceItemId?: string;
  warnings?: string[];
}

export function candidatePercent(candidate: RankingCandidate): number {
  return (candidate.rank / candidate.total) * 100;
}

function isValidCandidate(candidate: RankingCandidate): boolean {
  return (
    Number.isInteger(candidate.rank) &&
    Number.isInteger(candidate.total) &&
    candidate.rank >= 1 &&
    candidate.total >= 1 &&
    candidate.rank <= candidate.total &&
    candidate.category.trim().length > 0 &&
    !(candidate.warnings ?? []).includes("single_country")
  );
}

/**
 * Pick the strongest valid ranking: the lowest rank/total percentage among
 * the journal's own categories, using the most recent year available. When a
 * discipline is set, only categories in that Scimago subject area (or whose
 * name contains it) are considered, provided at least one exists.
 * Ties: smaller rank, then larger category, then alphabetical.
 */
export function chooseBestRanking(
  candidates: RankingCandidate[],
  discipline = "",
): RankingCandidate | null {
  const valid = candidates.filter(isValidCandidate);

  if (valid.length === 0) {
    return null;
  }

  const latestYear = valid.reduce((max, c) => (c.year > max ? c.year : max), "");
  const current = valid.filter((c) => c.year === latestYear);

  const wanted = normalizeText(discipline);
  const inDiscipline = wanted
    ? current.filter(
        (c) =>
          normalizeText(c.area ?? "").includes(wanted) ||
          normalizeText(c.category).includes(wanted),
      )
    : [];
  const pool = inDiscipline.length > 0 ? inDiscipline : current;

  return [...pool].sort((a, b) => {
    const diff = candidatePercent(a) - candidatePercent(b);

    if (Math.abs(diff) > 1e-9) {
      return diff;
    }

    if (a.rank !== b.rank) {
      return a.rank - b.rank;
    }

    if (a.total !== b.total) {
      return b.total - a.total;
    }

    return a.category.localeCompare(b.category);
  })[0]!;
}

// --- Automated access (challenge-aware, no evasion) ----------------------------

export class ScimagoBlockedError extends Error {
  constructor(public readonly url: string) {
    super("scimago_blocked");
  }
}

/** True for a bot-protection interstitial instead of real content. */
export function isChallengePage(status: number, body: string): boolean {
  return (
    status === 403 ||
    status === 429 ||
    status === 503 ||
    /<title>\s*Just a moment/i.test(body) ||
    /cf_chl_|challenge-platform|Verify you are human|Performing security verification/i.test(body) ||
    // Google Scholar's rate-limit page.
    /unusual traffic from your computer network/i.test(body)
  );
}

export interface JournalCategoryRef {
  categoryId: string;
  category: string;
  area: string;
}

/**
 * Read subject categories from a Scimago journal page: links to
 * journalrank.php?category=<id>, each attributed to the most recent
 * journalrank.php?area=<id> link before it.
 */
export function parseJournalCategories(html: string): JournalCategoryRef[] {
  const anchor = /<a\b[^>]*href="([^"]*journalrank\.php\?[^"]*)"[^>]*>([\s\S]*?)<\/a>/gi;
  const result: JournalCategoryRef[] = [];
  const seen = new Set<string>();
  let area = "";
  let match: RegExpExecArray | null;

  while ((match = anchor.exec(html)) !== null) {
    const href = decodeEntities(match[1]!);
    const label = squash(decodeEntities(stripTags(match[2]!)));
    const category = href.match(/[?&]category=(\d+)/)?.[1];
    const areaId = href.match(/[?&]area=(\d+)/)?.[1];

    if (category) {
      if (!seen.has(category) && label) {
        seen.add(category);
        result.push({ categoryId: category, category: label, area });
      }
    } else if (areaId && label) {
      area = label;
    }
  }

  return result;
}

/** First journal profile link (journalsearch.php?q=<sourceId>&tip=sid). */
export function parseSearchResultSourceId(html: string): string | null {
  return decodeEntities(html).match(/journalsearch\.php\?q=(\d+)&tip=sid/)?.[1] ?? null;
}

export type HttpGet = (url: string) => Promise<{ status: number; body: string }>;

export const defaultHttpGet: HttpGet = async (url) => {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 20_000);

  try {
    const response = await fetch(url, {
      signal: controller.signal,
      cache: "no-store",
      headers: { "User-Agent": "Elpis petition builder (journal ranking lookup)" },
    });

    return { status: response.status, body: await response.text() };
  } finally {
    clearTimeout(timer);
  }
};

/** Scimago throttles bursts: keep at least this long between requests. */
const MIN_INTERVAL_MS = 1200;
let lastRequest = 0;
/** Category exports are shared by many journals: fetch each once per hour. */
const exportCache = new Map<string, { at: number; text: string }>();

async function getOrBlock(get: HttpGet, url: string): Promise<string> {
  const cached = exportCache.get(url);

  if (cached && Date.now() - cached.at < 3_600_000) {
    return cached.text;
  }

  if (get === defaultHttpGet) {
    const wait = lastRequest + MIN_INTERVAL_MS - Date.now();

    if (wait > 0) {
      await new Promise((resolve) => setTimeout(resolve, wait));
    }

    lastRequest = Date.now();
  }

  const { status, body } = await get(url);

  if (isChallengePage(status, body)) {
    throw new ScimagoBlockedError(url);
  }

  if (status < 200 || status >= 300) {
    throw new Error(`scimago_http_${status}`);
  }

  if (url.includes("out=xls")) {
    exportCache.set(url, { at: Date.now(), text: body });
  }

  return body;
}

export interface AutoRankingResult {
  status: "ok" | "not_found" | "needs_input";
  candidates: RankingCandidate[];
  note?: string;
}

/**
 * Look the journal up on Scimago and rank it in each of its own categories.
 * Throws ScimagoBlockedError when Scimago serves a challenge page.
 */
export async function autoRankJournal(
  journal: { name: string; issns: string[] },
  get: HttpGet = defaultHttpGet,
): Promise<AutoRankingResult> {
  // Try every ISSN (print, electronic, linking), then the name.
  let sourceId: string | null = null;

  for (const query of [...journal.issns.map((issn) => ({ issn, name: journal.name })), { issn: undefined, name: journal.name }]) {
    sourceId = parseSearchResultSourceId(await getOrBlock(get, journalSearchUrl(query)));

    if (sourceId) {
      break;
    }
  }

  if (!sourceId) {
    return { status: "not_found", candidates: [], note: "Journal not found on Scimago." };
  }

  const profile = await getOrBlock(get, `${SCIMAGO_ORIGIN}/journalsearch.php?q=${sourceId}&tip=sid&clean=0`);
  const categories = parseJournalCategories(profile);

  if (categories.length === 0) {
    return {
      status: "needs_input",
      candidates: [],
      note: "Could not read the journal's Scimago categories automatically.",
    };
  }

  const candidates: RankingCandidate[] = [];

  for (const ref of categories) {
    const exportText = await getOrBlock(get, categoryRankingUrl(ref.categoryId, { export: true }));
    let list: ReturnType<typeof parseScimagoExport>;

    // One unreadable category must not lose the journal's other rankings.
    try {
      list = parseScimagoExport(exportText);
    } catch {
      continue;
    }

    const position = findInList(list, journal);

    if (!position || !list.year) {
      continue;
    }

    candidates.push({
      category: ref.category,
      categoryId: ref.categoryId,
      area: ref.area,
      year: list.year,
      rank: position.rank,
      total: position.total,
      method: "auto",
      listTitle: position.title,
      url: categoryRankingUrl(ref.categoryId, {
        year: list.year,
        page: pageForRank(position.rank),
      }),
      warnings: list.warnings,
    });
  }

  return candidates.length > 0
    ? { status: "ok", candidates }
    : {
        status: "needs_input",
        candidates: [],
        note: "The journal was not found in its Scimago category lists.",
      };
}
