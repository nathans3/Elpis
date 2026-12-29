import "server-only";
import { linkEvidenceCriteria, listEvidence } from "@/lib/db/repository";
import { STANDARD_REFERENCES, standardReferenceTag } from "@/lib/references/standard";
import { captureAsExhibit, quoteOnPage } from "./agent";
import { requestPage } from "./page-requests";
import { referenceGroups, referenceProbes } from "./reference-probes";
import type { JobContext } from "./jobs";

/**
 * Standard references (USCIS Policy Manual chapters, the metric papers the
 * letter quotes): each public page is printed once and filed with the
 * `ref:<id>` tag of every reference printed from it, after checking that the
 * quoted passages are on the printed page. Pages already attached are left
 * alone; pages that block automated access go to "Pages for you to save".
 */
export async function runReferencesJob(ctx: JobContext): Promise<void> {
  const groups = referenceGroups(STANDARD_REFERENCES);
  const evidence = (await listEvidence(ctx.db, ctx.petitionId)).filter((item) => item.deletedAt === null);

  ctx.setTotal(groups.length);

  for (const group of groups) {
    const key = group.url;

    if (ctx.isFinished(key)) continue;
    if (ctx.outOfTime()) return;

    const tags = group.references.map((reference) => standardReferenceTag(reference.id));
    const attached = evidence.find((item) => tags.some((tag) => item.criterionKeys.includes(tag)));

    if (attached) {
      // Give the attached copy the tags of every reference on the same page.
      const missing = tags.filter((tag) => !attached.criterionKeys.includes(tag));

      if (missing.length > 0) await linkEvidenceCriteria(ctx.db, attached.id, [...attached.criterionKeys, ...missing]);
      await ctx.finish(key);
      continue;
    }

    const first = group.references[0]!;
    const title = first.title;
    const probes = referenceProbes(group.references);

    await ctx.progress(`Printing ${title}…`);
    const page = await captureAsExhibit(ctx.db, ctx.petitionId, {
      url: group.url,
      title,
      tags,
      mustContain: [],
      accept: (text) => {
        const absent = probes.filter((probe) => !quoteOnPage(probe, text));

        return absent[0] ? `The printed page does not show the quoted passage “${absent[0].slice(0, 80)}…”.` : null;
      },
    });

    if (page.status === "ok") {
      await ctx.finish(key, `${title}: printed and filed.`);
      continue;
    }

    await requestPage(ctx.db, ctx.petitionId, {
      kind: "reference_page",
      criterion: "records",
      title: `Reference: ${title}`,
      url: group.url,
      why: `${page.reason} ${first.printHint}`.trim(),
      subjectType: "reference",
      subject: title,
      subjectKey: group.url,
      needs: [],
      quotes: [],
      extra: { reference_ids: group.references.map((reference) => reference.id).join("|") },
    });
    await ctx.finish(key, `${title}: could not be printed automatically (${page.reason}); it is in "Pages for you to save".`);
  }
}
