/**
 * OpenAlex (openalex.org): a free, open index of scholarly works. Used to
 * pre-fill the citation history (IV.B2: how many works cite the petitioner's
 * papers, from how many institutions, countries, fields and funders) and to
 * suggest citing papers for IV.B3. Every number is shown to the user to check
 * and is backed by an OpenAlex printout they attach.
 */

const API = "https://api.openalex.org/works";
/** Polite pool: OpenAlex asks for a contact; an app mailbox, never a user's. */
const MAILTO = process.env.OPENALEX_EMAIL ?? "";
const MAX_CITING = 1000;

export interface CitingWork {
  id: string;
  title: string;
  year: string;
  doi: string;
  /** Which of the petitioner's papers (by PMID) this work cites. */
  citesPmids: string[];
  institutions: string[];
  countries: string[];
}

export interface OpenAlexSummary {
  /** Total citations of the petitioner's papers (OpenAlex cited_by_count). */
  totalCitations: number;
  /** Distinct works citing at least one paper. */
  citingWorks: number;
  institutions: number;
  countries: number;
  fields: number;
  funders: number;
  /** Most frequent citing institutions, most first. */
  topInstitutions: string[];
  /** A few citing works per paper, for IV.B3 suggestions. */
  suggestions: CitingWork[];
  /** Works found for these PMIDs. */
  matchedPmids: string[];
}

type Json = Record<string, unknown>;
export type JsonGet = (url: string) => Promise<Json>;

const defaultGet: JsonGet = async (url) => {
  const response = await fetch(url, {
    cache: "no-store",
    headers: { "User-Agent": `Elpis petition builder${MAILTO ? ` (mailto:${MAILTO})` : ""}` },
    signal: AbortSignal.timeout(20_000),
  });

  if (!response.ok) {
    throw new Error(`openalex_http_${response.status}`);
  }

  return (await response.json()) as Json;
};

const arr = (value: unknown): Json[] => (Array.isArray(value) ? (value as Json[]) : []);
const str = (value: unknown): string => (typeof value === "string" ? value : typeof value === "number" ? String(value) : "");

function withMailto(params: URLSearchParams): string {
  if (MAILTO) {
    params.set("mailto", MAILTO);
  }

  if (process.env.OPENALEX_API_KEY) {
    params.set("api_key", process.env.OPENALEX_API_KEY);
  }

  return `${API}?${params.toString()}`;
}

/** Citation summary for the given PMIDs (papers OpenAlex does not know are skipped). */
export async function fetchOpenAlexSummary(pmids: string[], get: JsonGet = defaultGet): Promise<OpenAlexSummary> {
  const ids = [...new Set(pmids.filter((pmid) => /^\d+$/.test(pmid)))];
  const works: { id: string; pmid: string; cited: number }[] = [];

  for (let start = 0; start < ids.length; start += 50) {
    const batch = ids.slice(start, start + 50);
    const page = await get(
      withMailto(new URLSearchParams({ filter: `pmid:${batch.join("|")}`, "per-page": "50", select: "id,ids,cited_by_count" })),
    );

    for (const work of arr(page.results)) {
      const pmid = str((work.ids as Json | undefined)?.pmid).replace(/\D+/g, "");

      if (pmid) {
        works.push({ id: str(work.id).replace(/^https:\/\/openalex\.org\//, ""), pmid, cited: Number(work.cited_by_count) || 0 });
      }
    }
  }

  const byWork = new Map(works.map((work) => [work.id, work.pmid]));
  const citing = new Map<string, CitingWork>();
  const institutionCounts = new Map<string, number>();
  const countries = new Set<string>();
  const fields = new Set<string>();
  const funders = new Set<string>();

  for (let start = 0; start < works.length && citing.size < MAX_CITING; start += 50) {
    const batch = works.slice(start, start + 50).map((work) => work.id);
    let cursor = "*";

    while (cursor && citing.size < MAX_CITING) {
      const page = await get(
        withMailto(
          new URLSearchParams({
            filter: `cites:${batch.join("|")}`,
            "per-page": "200",
            cursor,
            select: "id,title,publication_year,doi,authorships,primary_topic,funders,referenced_works",
          }),
        ),
      );

      for (const work of arr(page.results)) {
        const id = str(work.id).replace(/^https:\/\/openalex\.org\//, "");

        if (citing.has(id)) {
          continue;
        }

        const institutions = new Set<string>();
        const workCountries = new Set<string>();

        for (const authorship of arr(work.authorships)) {
          for (const institution of arr(authorship.institutions)) {
            const name = str(institution.display_name);

            if (name) {
              institutions.add(name);
            }

            const country = str(institution.country_code);

            if (country) {
              workCountries.add(country);
            }
          }
        }

        institutions.forEach((name) => institutionCounts.set(name, (institutionCounts.get(name) ?? 0) + 1));
        workCountries.forEach((country) => countries.add(country));
        const field = str(((work.primary_topic as Json | undefined)?.field as Json | undefined)?.display_name);

        if (field) {
          fields.add(field);
        }

        for (const entry of arr(work.funders)) {
          const funder = str(entry.display_name);

          if (funder) {
            funders.add(funder);
          }
        }

        const cites = arr(work.referenced_works as unknown)
          .map((ref) => str(ref).replace(/^https:\/\/openalex\.org\//, ""))
          .filter((ref) => byWork.has(ref))
          .map((ref) => byWork.get(ref)!);

        citing.set(id, {
          id,
          title: str(work.title),
          year: str(work.publication_year),
          doi: str(work.doi),
          citesPmids: [...new Set(cites)],
          institutions: [...institutions],
          countries: [...workCountries],
        });
      }

      cursor = str((page.meta as Json | undefined)?.next_cursor);

      if (arr(page.results).length === 0) {
        break;
      }
    }
  }

  // Up to 5 suggestions per paper, newest first: candidates for IV.B3.
  const suggestions: CitingWork[] = [];

  for (const work of works) {
    suggestions.push(
      ...[...citing.values()]
        .filter((entry) => entry.citesPmids.includes(work.pmid) && entry.title)
        .sort((a, b) => Number(b.year) - Number(a.year))
        .slice(0, 5),
    );
  }

  return {
    totalCitations: works.reduce((sum, work) => sum + work.cited, 0),
    citingWorks: citing.size,
    institutions: institutionCounts.size,
    countries: countries.size,
    fields: fields.size,
    funders: funders.size,
    topInstitutions: [...institutionCounts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 10).map(([name]) => name),
    suggestions: [...new Map(suggestions.map((work) => [work.id, work])).values()].slice(0, 40),
    matchedPmids: works.map((work) => work.pmid),
  };
}

/** Where the latest OpenAlex summary is kept (criterion_inputs key). */
export const OPENALEX_KEY = "openalex";

export function openAlexInputs(summary: OpenAlexSummary, today = new Date().toISOString().slice(0, 10)): Record<string, string> {
  return {
    total_citations: String(summary.totalCitations),
    citing_works: String(summary.citingWorks),
    institutions: String(summary.institutions),
    countries: String(summary.countries),
    fields: String(summary.fields),
    funders: String(summary.funders),
    top_institutions: summary.topInstitutions.join("; "),
    suggestions: JSON.stringify(summary.suggestions.map((work) => ({ ...work, institutions: work.institutions.slice(0, 4) }))),
    matched_pmids: summary.matchedPmids.join(","),
    as_of: today,
  };
}

export function readOpenAlexSuggestions(values: Record<string, string> | undefined): CitingWork[] {
  try {
    const parsed = JSON.parse(values?.suggestions ?? "[]") as CitingWork[];

    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}
