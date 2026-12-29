import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { listEvidence, listPetitions, listRows } from "@/lib/db/repository";
import { evidenceBytes } from "@/lib/quotes/verify";
import { storeGeneratedPdf } from "@/lib/pipeline/store";
import { saveRow } from "@/lib/records/save-row";

/**
 * Pages already verified in the user's OTHER petitions (a journal's About
 * page, a publisher's reviewer criteria, a conference's rules), whether Elpis
 * printed them or the user saved them. A later petition reuses them instead
 * of researching again or asking the user to save the same page twice: the
 * page is copied in as this petition's exhibit (with its original source and
 * date) and the quotation is checked again against it.
 */
export async function reuseVerifiedQuotes(
  db: SupabaseClient,
  petitionId: string,
  userId: string,
  subject: { type: string; key: string; name: string },
  kinds: string[],
): Promise<string[]> {
  if (kinds.length === 0) return [];

  const others = (await listPetitions(db).catch(() => [])).filter((petition) => petition.ownerId === userId && petition.id !== petitionId);
  const reused: string[] = [];
  const copied = new Map<string, string>();

  for (const other of others) {
    const quotes = (await listRows(db, other.id)).filter(
      (row) =>
        row.tableKey === "quotes" &&
        row.values.subject_type === subject.type &&
        row.values.subject_key === subject.key &&
        kinds.includes(row.values.kind ?? "") &&
        !reused.includes(row.values.kind ?? "") &&
        row.values.verification === "verified" &&
        row.values.source_evidence,
    );

    if (quotes.length === 0) continue;

    const evidence = await listEvidence(db, other.id);

    for (const quote of quotes) {
      const sourceId = quote.values.source_evidence!;
      let evidenceId = copied.get(sourceId);

      if (!evidenceId) {
        const item = evidence.find((entry) => entry.id === sourceId && entry.deletedAt === null);
        const bytes = item ? await evidenceBytes(db, other.id, sourceId) : null;

        if (!item || !bytes) continue;

        const copy = await storeGeneratedPdf(db, {
          petitionId,
          bytes,
          title: item.title,
          criterionKeys: item.criterionKeys,
          researchMeta: item.researchMeta ?? {
            sourceUrl: "",
            resolvedDomain: "",
            officialDomainVerified: false,
            retrievedAt: new Date().toISOString(),
            quote: "",
            emphasisPhrase: null,
            query: null,
          },
        });
        evidenceId = copy.id;
        copied.set(sourceId, evidenceId);
      }

      const saved = await saveRow(db, petitionId, userId, {
        criterionKey: "records",
        tableKey: "quotes",
        values: {
          subject_type: subject.type,
          subject: subject.name,
          kind: quote.values.kind ?? "",
          quote: quote.values.quote ?? "",
          emphasis: quote.values.emphasis ?? "",
          source_evidence: evidenceId,
          source: "reused",
        },
        evidenceItemIds: [],
      });

      if (saved.values.verification === "verified") reused.push(quote.values.kind ?? "");
    }
  }

  return reused;
}
