import { z } from "zod";
import { getAuth } from "@/lib/auth";
import { serverEnv } from "@/lib/env";
import { createPubmedFetcher } from "@/lib/pipeline/pubmed";
import { journalDisplayName } from "@/lib/pipeline/journal-name";
import { matchClient, parseClientName, type ClientMatch } from "@/lib/pipeline/enrich";
import { convertIds } from "@/lib/pipeline/idconv";
import { normalizePmid, isPmid } from "@/lib/validation/schemas";
import { badRequest, fail, guard, ok, unauthorized } from "@/lib/api/respond";

const bodySchema = z.object({
  pmids: z.array(z.string().max(40)).min(1).max(200),
  /** The petitioner's name as printed on the letter, to find them among the authors. */
  name: z.string().max(200).optional(),
  /** The petitioner's institutions, to tell apart authors with the same name. */
  hints: z.array(z.string().max(300)).max(40).optional(),
});

export interface PubmedLookup {
  pmid: string;
  status: "found" | "not_found" | "invalid";
  title?: string;
  journal?: string;
  /** Every year PubMed gives (online and print can differ). */
  years?: string[];
  /** The print (journal issue) year, cited by default when the years differ. */
  printYear?: string;
  issns?: string[];
  authors?: { position: number; name: string; equalContrib: boolean; affiliation: string }[];
  /** Every author position, group authors included. */
  authorCount?: number;
  /** The petitioner's position among the authors, when found. */
  clientPosition?: number | null;
  /** How sure Elpis is about that position, and who else it could be. */
  match?: ClientMatch;
  grantCount?: number;
  /** PubMed Central ID when the paper is in PMC (its PDF can be attached). */
  pmcid?: string;
}

/**
 * Look up many PMIDs at once for the intake: what PubMed states about each
 * paper, cleaned for the letter (journal name), plus where the petitioner is
 * in the author list. Nothing is saved here; the user reviews it first.
 */
export async function POST(request: Request) {
  return guard(async () => {
    if (!(await getAuth())) {
      return unauthorized();
    }

    const parsed = bodySchema.safeParse(await request.json().catch(() => null));

    if (!parsed.success) {
      return badRequest("invalid_body");
    }

    const pmids = [...new Set(parsed.data.pmids.map((raw) => normalizePmid(raw.trim())).filter(Boolean))];
    const valid = pmids.filter(isPmid);
    let found: Map<string, import("@/lib/pipeline/pubmed").PubmedArticle>;

    try {
      found = valid.length > 0 ? await createPubmedFetcher(serverEnv.pubmedApiKey)(valid) : new Map();
    } catch {
      return fail("pubmed_unavailable", 503, "PubMed could not be reached.");
    }

    const client = parseClientName(parsed.data.name ?? "");
    const hints = parsed.data.hints ?? [];
    const pmcids = new Map(
      (await convertIds([...found.keys()]).catch(() => [])).filter((record) => record.pmid).map((record) => [record.pmid, record.pmcid]),
    );
    const results: PubmedLookup[] = pmids.map((pmid) => {
      if (!isPmid(pmid)) {
        return { pmid, status: "invalid" };
      }

      const article = found.get(pmid);

      if (!article) {
        return { pmid, status: "not_found" };
      }

      return {
        pmid,
        status: "found",
        title: article.title.replace(/\.\s*$/, ""),
        journal: journalDisplayName(article),
        years: article.years,
        printYear: article.printYear,
        issns: article.issns,
        authors: article.authors.map((author) => ({
          position: author.position,
          name: author.displayName,
          equalContrib: Boolean(author.equalContrib),
          affiliation: author.affiliations.join("; "),
        })),
        authorCount: article.authorCount ?? Math.max(0, ...article.authors.map((author) => author.position)),
        ...(() => {
          const match = matchClient(article, client, hints);

          return { match, clientPosition: match.position };
        })(),
        grantCount: article.grants.length,
        pmcid: pmcids.get(pmid) || undefined,
      };
    });

    return ok(results);
  });
}
