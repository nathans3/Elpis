import { getAuth } from "@/lib/auth";
import { serverEnv } from "@/lib/env";
import { createPubmedFetcher } from "@/lib/pipeline/pubmed";
import { journalDisplayName } from "@/lib/pipeline/journal-name";
import { normalizePmid, isPmid } from "@/lib/validation/schemas";
import { badRequest, fail, guard, notFound, ok, unauthorized } from "@/lib/api/respond";

/**
 * Look up one PMID for the intake form: the article title, the journal and the
 * publication year, exactly as PubMed records them. When PubMed lists more than
 * one year (online vs. print issue), no year is returned: the user chooses.
 */
export async function GET(_request: Request, { params }: { params: { pmid: string } }) {
  return guard(async () => {
    if (!(await getAuth())) {
      return unauthorized();
    }

    const pmid = normalizePmid(params.pmid);

    if (!isPmid(pmid)) {
      return badRequest("invalid_pmid");
    }

    let found;

    try {
      found = (await createPubmedFetcher(serverEnv.pubmedApiKey)([pmid])).get(pmid);
    } catch {
      return fail("pubmed_unavailable", 503, "PubMed could not be reached.");
    }

    if (!found) {
      return notFound();
    }

    return ok({
      pmid,
      title: found.title.replace(/\.\s*$/, ""),
      journal: journalDisplayName(found),
      year: found.years.length === 1 ? found.years[0]! : found.printYear && found.years.includes(found.printYear) ? found.printYear : "",
      years: found.years,
    });
  });
}
