import "server-only";
import { getInputs, listRows } from "@/lib/db/repository";
import { saveRow } from "@/lib/records/save-row";
import { evidenceBytes, extractPdfText } from "@/lib/quotes/verify";
import { pickLetterQuotes } from "./letters";
import type { JobContext } from "./jobs";

/**
 * Recommendation letters into the petition: for each signed letter, the
 * writer's strongest sentences about the work are picked from the letter's
 * own text and saved on the letter's row, where they are checked word for
 * word against the PDF. No Claude needed. Sentences the user chose are kept.
 */
export async function runLettersJob(ctx: JobContext): Promise<void> {
  const rows = (await listRows(ctx.db, ctx.petitionId)).filter((row) => row.tableKey === "recommendation_letters" && row.evidenceItemIds.length > 0);
  const fullName = ((await getInputs(ctx.db, ctx.petitionId)).records?.full_name ?? "").replace(/,.*$/, "").trim();
  const lastName = fullName.split(/\s+/).at(-1) ?? "";

  ctx.setTotal(rows.length);

  for (const row of rows) {
    const key = `${row.id}:${row.evidenceItemIds[0]}`;
    const writer = row.values.writer_name?.trim() || "the writer";

    if (ctx.isFinished(key)) continue;
    if (ctx.outOfTime()) return;

    // The user's own choice (or an earlier pick) stays.
    if ((row.values.quote ?? "").trim()) {
      await ctx.finish(key, `${writer}: kept the sentence already chosen.`);
      continue;
    }

    await ctx.progress(`Reading the letter from ${writer}…`);
    const bytes = await evidenceBytes(ctx.db, ctx.petitionId, row.evidenceItemIds[0]!);
    const text = bytes ? await extractPdfText(bytes).catch(() => "") : "";

    if (!text.trim()) {
      await ctx.finish(key, `${writer}: the letter's text could not be read (a scan?). Type the sentence to quote on the letter's row.`, true);
      continue;
    }

    const picks = pickLetterQuotes(text, lastName);

    if (picks.length === 0) {
      await ctx.finish(key, `${writer}: no sentence about the significance of your work stood out. Choose one on the letter's row if you want it quoted.`);
      continue;
    }

    const saved = await saveRow(ctx.db, ctx.petitionId, ctx.userId, {
      rowId: row.id,
      criterionKey: row.criterionKey,
      tableKey: row.tableKey,
      values: {
        ...row.values,
        quote: picks[0]!.quote,
        quote_emphasis: picks[0]!.emphasis.join(" | "),
        quote_2: picks[1]?.quote ?? "",
        quote_2_emphasis: picks[1]?.emphasis.join(" | ") ?? "",
      },
      evidenceItemIds: row.evidenceItemIds,
    });
    const verified = saved.values.quote_verification === "verified";

    await ctx.finish(key, verified ? `${writer}: quoted “${picks[0]!.quote.slice(0, 90)}…”` : `${writer}: picked a sentence, but it could not be matched in the PDF; check it on the letter's row.`, !verified);
  }
}
