import "server-only";
import { z } from "zod/v4";
import { listRows } from "@/lib/db/repository";
import { PRIOR_FINDING_CRITERIA, PRIOR_FINDING_KINDS } from "@/lib/criteria/tables";
import { saveRow } from "@/lib/records/save-row";
import { evidenceBytes } from "@/lib/quotes/verify";
import { readPdfWithClaude } from "./agent";
import type { JobContext } from "./jobs";

/**
 * Read every previous USCIS decision in full and pull out, word for word,
 * each statement that helps the new petition: where the officer found a
 * criterion met, or acknowledged originality or novelty, or noted another
 * approval (e.g. NIW). Each statement is saved as a finding for the
 * criterion it belongs to and is checked against the decision PDF before the
 * letter may quote it. Denial reasoning is never used.
 */

const CRITERIA = PRIOR_FINDING_CRITERIA.map((option) => option.value) as [string, ...string[]];
const KINDS = PRIOR_FINDING_KINDS.map((option) => option.value) as [string, ...string[]];

const Findings = z.object({
  findings: z.array(
    z.object({
      criterion: z.enum(CRITERIA).describe("The criterion of the new petition this statement supports."),
      kind: z.enum(KINDS),
      officer_heading: z.string().describe("The criterion heading as the officer wrote it, e.g. '8 C.F.R. § 204.5(h)(3)(iv)…', or empty."),
      quote: z.string().describe("The officer's statement, copied word for word (one to three consecutive sentences)."),
      emphasis: z.array(z.string()).describe("A few words inside the quote to emphasise, e.g. 'meets this criterion', 'novelty'."),
    }),
  ),
});

const SYSTEM = `You read a USCIS decision (approval, denial, RFE or NOID) on an earlier petition of the same person, to find statements the person can quote in a new EB-1A petition. Be thorough: read every page. Accuracy matters more than speed.

Report every statement where the officer, in their own words:
- meets_criterion: found that the evidence meets a criterion (e.g. "The submitted evidence meets this criterion.", "The petitioner has established that the beneficiary meets this criterion"). Include the factual sentence before it when it says what the person did (reviewed manuscripts, authored articles…).
- publication_originality: said that publication alone may serve as evidence of originality.
- letters_novelty: said the expert letters reflect the novelty / originality of the work.
- acceptance_originality: said a publisher must find new and useful information before accepting research.
- partial_acknowledgment: acknowledged part of a criterion favourably (e.g. originality conceded while major significance was not).
- other_approval: noted that another petition (e.g. National Interest Waiver) was approved.

Rules:
- Copy quotes exactly as printed (you may start or stop mid-paragraph, but never change words).
- Never report the officer's reasons for denying something, and never statements about other people.
- Map each statement to the new petition's criterion: judging = peer review / panels; authorship = scholarly articles; original_contributions = originality / novelty; major_significance = major significance; awards; sustained_acclaim; top_of_field; prospective_benefit = NIW / benefit to the US; other = anything else.
- If the decision contains nothing usable, return an empty list.`;

const norm = (value: string) => value.toLowerCase().replace(/\s+/g, " ").trim();

export async function runDecisionsJob(ctx: JobContext): Promise<void> {
  const rows = await listRows(ctx.db, ctx.petitionId);
  const decisions = rows
    .filter((row) => row.tableKey === "prior_petitions" && row.evidenceItemIds[0])
    .map((row) => ({ id: row.evidenceItemIds[0]!, label: [row.values.form, row.values.decision_date].filter(Boolean).join(", ") || "a previous decision" }));
  const existing = rows.filter((row) => row.tableKey === "prior_findings");

  ctx.setTotal(decisions.length);

  for (const decision of decisions) {
    if (ctx.isFinished(decision.id)) continue;
    if (ctx.outOfTime()) return;

    await ctx.progress(`Reading ${decision.label}…`);
    const bytes = await evidenceBytes(ctx.db, ctx.petitionId, decision.id);

    if (!bytes) {
      await ctx.finish(decision.id, `${decision.label}: the PDF could not be opened. Upload it again in About you.`, true);
      continue;
    }

    const { findings } = await readPdfWithClaude(bytes, SYSTEM, "List every usable statement in this decision.", Findings);
    let saved = 0;
    let unchecked = 0;

    for (const finding of findings) {
      const quote = finding.quote.trim();

      if (!quote || existing.some((row) => norm(row.values.quote ?? "") === norm(quote))) continue;

      const row = await saveRow(ctx.db, ctx.petitionId, ctx.userId, {
        criterionKey: "records",
        tableKey: "prior_findings",
        values: {
          criterion: finding.criterion,
          kind: finding.kind,
          quote,
          emphasis: finding.emphasis.filter((word) => quote.toLowerCase().includes(word.toLowerCase())).join(" | "),
          officer_heading: finding.officer_heading.trim(),
          decision_evidence: decision.id,
          source: "elpis",
        },
        evidenceItemIds: [],
      });

      existing.push(row);

      if (row.values.quote_verification === "verified") saved += 1;
      else unchecked += 1;
    }

    await ctx.finish(
      decision.id,
      findings.length === 0
        ? `${decision.label}: nothing in it can be quoted in your favour.`
        : `${decision.label}: found ${saved} statement${saved === 1 ? "" : "s"} to quote${unchecked > 0 ? ` (${unchecked} more to check by eye: the scan could not be matched word for word)` : ""}.`,
    );
  }
}
