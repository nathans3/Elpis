import "server-only";
import { z } from "zod/v4";
import { getInputs, listRows } from "@/lib/db/repository";
import { petitionerName } from "@/lib/records/petitioner";
import { saveRow } from "@/lib/records/save-row";
import { evidenceBytes } from "@/lib/quotes/verify";
import { captureAsExhibit, readPdfWithClaude, webResearch } from "./agent";
import { requestPage } from "./page-requests";
import type { JobContext } from "./jobs";

/**
 * Editorial boards: the user gives only the journal. For each one Elpis
 * looks for the journal's own editorial-board page that lists the
 * petitioner, files it as the exhibit "[Name] serves on the [Board] of
 * [Journal]" (only if the printed page shows both the journal and the
 * petitioner's surname), and reads the board's exact name from it. When the
 * user uploaded an appointment email or page instead, the board name is read
 * from that PDF.
 */

const BoardPage = z.object({
  found: z.boolean().describe("True only if an official page of this journal lists this person as a board member."),
  page_url: z.string().describe("URL of that page (journal or publisher site), or empty."),
  board_name: z.string().describe("The board's name exactly as the page titles it, e.g. 'Editorial Board', 'Editorial Review Board', 'Reviewer Board'."),
  name_as_listed: z.string().describe("The person's name exactly as written on the page."),
  note: z.string().describe("One short sentence on what was found or why not."),
});

const BoardFromLetter = z.object({
  board_name: z.string().describe("The board the person was appointed to, exactly as the document names it, or empty."),
  journal: z.string().describe("The journal named in the document, or empty."),
});

const SYSTEM = `You confirm editorial board memberships for an immigration petition. Accuracy matters more than speed.
- Find the journal's OWN official editorial board page (journal or publisher website) and read it (web_fetch).
- Only answer found=true if that page lists this exact person (same surname and matching given name or initials).
- Report the board's name exactly as the page titles the section the person is listed in. Never guess.`;

const surnameOf = (name: string) => name.trim().split(/\s+/).pop() ?? "";

export async function runBoardsJob(ctx: JobContext): Promise<void> {
  const [rows, inputs] = await Promise.all([listRows(ctx.db, ctx.petitionId), getInputs(ctx.db, ctx.petitionId)]);
  const person = petitionerName(inputs).replace(/,.*$/, "").replace(/^(dr|prof)\.?\s+/i, "").trim();
  const boards = rows.filter((row) => row.tableKey === "editorial_boards" && (row.values.journal ?? "").trim());

  ctx.setTotal(boards.length);

  for (const row of boards) {
    const key = row.id;
    const journal = row.values.journal!.trim();

    if (ctx.isFinished(key)) continue;
    if (ctx.outOfTime()) return;

    // The user attached their own evidence: read the board name from it.
    if (row.evidenceItemIds.length > 0 && row.values.found_by !== "elpis") {
      if (!(row.values.role ?? "").trim()) {
        await ctx.progress(`Reading your evidence for ${journal}…`);
        const bytes = await evidenceBytes(ctx.db, ctx.petitionId, row.evidenceItemIds[0]!);
        const read = bytes
          ? await readPdfWithClaude(bytes, "You read one document proving an editorial board appointment. Report only what it states.", `Which board of which journal does this document appoint or list the person on? The journal should be "${journal}".`, BoardFromLetter)
          : null;

        await saveRow(ctx.db, ctx.petitionId, ctx.userId, {
          rowId: row.id,
          criterionKey: row.criterionKey,
          tableKey: row.tableKey,
          values: { ...row.values, role: read?.board_name.trim() || "Editorial Board", found_by: "user", board_status: "found" },
          evidenceItemIds: row.evidenceItemIds,
        });
      }

      await ctx.finish(key, `${journal}: using the evidence you attached.`);
      continue;
    }

    if (row.values.board_status === "found" && row.evidenceItemIds.length > 0) {
      await ctx.finish(key);
      continue;
    }

    if (!person) {
      await ctx.finish(key, `${journal}: add your name in About you so Elpis can find you on the board page.`, true);
      continue;
    }

    await ctx.progress(`Looking for ${person} on the editorial board of ${journal}…`);
    const { data, pages } = await webResearch({
      system: SYSTEM,
      prompt: `Person: "${person}".\nJournal: "${journal}".\nFind the journal's official editorial board page that lists this person.`,
      schema: BoardPage,
    });

    const board = data.board_name.trim() || "Editorial Board";
    const listed = data.name_as_listed.trim();
    const page =
      data.found && data.page_url
        ? await captureAsExhibit(ctx.db, ctx.petitionId, {
            url: data.page_url,
            title: `${person} serves on the ${board} of ${journal}`,
            tags: ["judging", "judging:editorial_boards"],
            mustContain: [surnameOf(listed || person), journal.split(/[:(]/)[0]!.trim()],
            fallbackText: pages.get(data.page_url),
          })
        : null;

    if (page?.status === "ok") {
      await saveRow(ctx.db, ctx.petitionId, ctx.userId, {
        rowId: row.id,
        criterionKey: row.criterionKey,
        tableKey: row.tableKey,
        values: { ...row.values, role: board, board_page_url: data.page_url, found_by: "elpis", board_status: "found", board_note: "" },
        evidenceItemIds: [page.item.id],
      });
      await ctx.finish(key, `${journal}: found you on its ${board} page and filed it as an exhibit.`);
    } else {
      const reason = page?.status === "rejected" ? page.reason : data.note;
      await saveRow(ctx.db, ctx.petitionId, ctx.userId, {
        rowId: row.id,
        criterionKey: row.criterionKey,
        tableKey: row.tableKey,
        values: { ...row.values, board_status: "not_found", board_note: reason.slice(0, 300) },
        evidenceItemIds: row.evidenceItemIds,
      });
      await requestPage(ctx.db, ctx.petitionId, {
        kind: "board_page",
        criterion: "judging",
        title: `${journal} editorial board page listing you (or your appointment email)`,
        url: data.page_url || `https://www.google.com/search?q=${encodeURIComponent(`${journal} editorial board`)}`,
        why: reason,
        subjectType: "journal",
        subject: journal,
        subjectKey: key,
        needs: [],
        quotes: [],
        extra: { board_row_id: row.id, person },
      });
      await ctx.finish(key, `${journal}: couldn't confirm you on its board page online (${reason}). Add your appointment email (PDF) to this journal's row, or save the board page from “Pages for you to save”.`, true);
    }
  }
}
