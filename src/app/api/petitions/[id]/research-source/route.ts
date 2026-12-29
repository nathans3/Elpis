import { requirePetitionOwner } from "@/lib/auth";
import {
  insertEvidence,
  nextOrderIndex,
  writeAudit,
} from "@/lib/db/repository";
import { verifySource, validateQuoteIntegrity } from "@/lib/research/verify";
import { badRequest, fail, guard, ok, unauthorized } from "@/lib/api/respond";
import { z } from "zod";

const sourceSchema = z.object({
  criterionKey: z.string().min(1),
  journalName: z.string().min(1).max(300),
  url: z.string().url(),
  pageTitle: z.string().min(1).max(500),
  publisher: z.string().max(300).optional(),
  quote: z.string().min(6).max(4000),
  emphasisPhrase: z.string().max(500).nullable().optional(),
});

/**
 * Approve an official journal-policy source. The source is verified (official
 * domain + name match) and the quote's integrity is enforced before it is
 * stored as an agent-researched evidence item, ready to be cited by the draft.
 */
export async function POST(
  request: Request,
  { params }: { params: { id: string } },
) {
  return guard(async () => {
    const auth = await requirePetitionOwner(params.id);

    if (!auth) {
      return unauthorized();
    }

    const body = await request.json().catch(() => null);
    const parsed = sourceSchema.safeParse(body);

    if (!parsed.success) {
      return badRequest("invalid_source");
    }

    const verification = verifySource({
      journalName: parsed.data.journalName,
      url: parsed.data.url,
      pageTitle: parsed.data.pageTitle,
      publisher: parsed.data.publisher,
    });

    if (!verification.ok) {
      return fail("source_unverified", 422, verification.reasons.join(","));
    }

    const emphasis = parsed.data.emphasisPhrase ?? null;
    const integrity = validateQuoteIntegrity(parsed.data.quote, emphasis);

    if (!integrity.ok) {
      return fail("quote_integrity", 422, integrity.reason);
    }

    const orderIndex = await nextOrderIndex(auth.db, params.id);
    const item = await insertEvidence(auth.db, {
      petitionId: params.id,
      title: `About ${parsed.data.journalName}`,
      orderIndex,
      source: "agent_research",
      storagePath: null,
      byteSize: 0,
      checksum: null,
      criterionKeys: [parsed.data.criterionKey],
      verificationStatus: "verified",
      scanClean: true,
      researchMeta: {
        sourceUrl: parsed.data.url,
        resolvedDomain: verification.resolvedDomain,
        officialDomainVerified: verification.officialDomainVerified,
        retrievedAt: new Date().toISOString(),
        quote: parsed.data.quote,
        emphasisPhrase: emphasis,
        query: parsed.data.journalName,
      },
    });

    await writeAudit(auth.db, {
      petitionId: params.id,
      actorId: auth.userId,
      action: "research.source.approve",
      detail: { evidenceId: item.id, domain: verification.resolvedDomain },
    });

    return ok(item, { status: 201 });
  });
}
