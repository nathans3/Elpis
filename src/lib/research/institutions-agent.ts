import "server-only";
import { z } from "zod/v4";
import { getInputs, listRows } from "@/lib/db/repository";
import { institutionKey } from "@/lib/pipeline/affiliation";
import { saveRow } from "@/lib/records/save-row";
import { captureAsExhibit, quoteOnPage, webResearch } from "./agent";
import { carnegieLevel, isUnitedStates, qsRank } from "./institution-standing";
import { requestPage } from "./page-requests";
import type { JobContext } from "./jobs";

/**
 * VI.A (and the peers of VI.F): the standing of every institution the
 * petitioner worked at (current and past, from the employment history and
 * the profile) and of each comparison peer's institution. U.S. institutions:
 * the Carnegie Classification page (carnegieclassifications.acenet.edu),
 * kept only when it states very high or high research activity. Elsewhere:
 * the institution's QS World University Rankings page. The page is filed as
 * the exhibit and the quoted line checked against it.
 */

const Standing = z.object({
  country: z.string().describe("Country of the institution (e.g. 'United States', 'Canada')."),
  carnegie_url: z.string().describe("For a U.S. institution: its page on carnegieclassifications.acenet.edu, or empty."),
  carnegie_quote: z.string().describe("The classification exactly as printed on that page (e.g. 'Doctoral Universities – Very high research activity' or 'R1'), or empty."),
  qs_url: z.string().describe("For an institution outside the U.S.: its page on topuniversities.com (QS World University Rankings), or empty."),
  qs_quote: z.string().describe("The text on that page giving its QS World University Rankings position, copied exactly (e.g. '# 21 QS World University Rankings 2026'), or empty."),
  note: z.string(),
});

const SYSTEM = `You check universities' standing for an immigration petition. Accuracy matters more than speed.
- U.S. institutions: find the institution's own page on the official Carnegie Classification site (carnegieclassifications.acenet.edu) and copy its research-activity classification exactly as printed.
- Institutions outside the U.S.: find the institution's page on topuniversities.com and copy the text giving its QS World University Rankings position exactly as printed.
- Read each page (web_fetch). Never estimate, never use other sites. Leave fields empty if not found.`;

export interface InstitutionTarget {
  name: string;
  country: string;
  role: "employer" | "peer";
}

/** Every institution to check: the petitioner's employers (current and past) and the peers' institutions. */
export function institutionTargets(rows: { tableKey: string; values: Record<string, string> }[], profileEmployer: string): InstitutionTarget[] {
  const targets = new Map<string, InstitutionTarget>();
  const add = (name: string, country: string, role: InstitutionTarget["role"]) => {
    const key = institutionKey(name);

    if (!key) return;

    const current = targets.get(key);
    targets.set(key, { name: current?.name ?? name.trim(), country: current?.country || country.trim(), role: current?.role === "employer" ? "employer" : role });
  };

  if (profileEmployer.trim()) add(profileEmployer, "", "employer");

  for (const row of rows) {
    if (row.tableKey === "employment_history" && row.values.employer?.trim()) add(row.values.employer, row.values.country ?? "", "employer");
    if (row.tableKey === "peers" && row.values.institution?.trim()) add(row.values.institution, row.values.country ?? "", "peer");
  }

  return [...targets.values()];
}

export async function runInstitutionsJob(ctx: JobContext): Promise<void> {
  const rows = await listRows(ctx.db, ctx.petitionId);
  const records = (await getInputs(ctx.db, ctx.petitionId)).records ?? {};
  const targets = institutionTargets(rows, records.employer ?? "");
  const profiles = rows.filter((row) => row.tableKey === "institutions");

  ctx.setTotal(targets.length);

  for (const target of targets) {
    const key = institutionKey(target.name);

    if (ctx.isFinished(key)) continue;
    if (ctx.outOfTime()) return;

    const profile = profiles.find((row) => row.values.institution_key === key);
    const roles = [...new Set([...(profile?.values.roles ?? "").split(",").map((role) => role.trim()).filter(Boolean), target.role])].join(",");

    // Already documented: keep it until the run starts fresh.
    if ((profile?.values.carnegie && profile.values.carnegie_evidence) || (profile?.values.world_ranking && profile.values.ranking_evidence)) {
      await ctx.finish(key);
      continue;
    }

    await ctx.progress(`Checking ${target.name}'s Carnegie Classification or QS ranking…`);
    const { data, pages } = await webResearch({
      system: SYSTEM,
      prompt: `Institution: "${target.name}"${target.country ? ` (${target.country})` : ""}. Find its Carnegie Classification (if in the U.S.) or its QS World University Rankings position (if not).`,
      schema: Standing,
      maxSearches: 6,
      maxFetches: 6,
    });
    const country = target.country || data.country.trim();
    const values: Record<string, string> = { ...(profile?.values ?? {}), institution: profile?.values.institution ?? target.name, country: profile?.values.country || country, roles, source: "elpis" };
    let found = "";
    let asked = false;

    if (isUnitedStates(country) || (!country && data.carnegie_url)) {
      const level = carnegieLevel(data.carnegie_quote);

      if (data.carnegie_url && level) {
        const page = await captureAsExhibit(ctx.db, ctx.petitionId, {
          url: data.carnegie_url,
          title: `${target.name} - Carnegie Classification of Institutions of Higher Education`,
          tags: ["top_of_field", "top_of_field:carnegie"],
          mustContain: [],
          fallbackText: pages.get(data.carnegie_url),
          quote: data.carnegie_quote,
          accept: (text) => (quoteOnPage(data.carnegie_quote, text) && carnegieLevel(text) ? null : "The classification is not on the page."),
        });

        if (page.status === "ok") {
          values.carnegie = level;
          values.carnegie_evidence = page.item.id;
          found = `${level.toLowerCase()} (Carnegie Classification)`;
        } else {
          await askToSave(ctx, target.name, key, "carnegie", data.carnegie_url, data.carnegie_quote, page.reason);
          asked = true;
        }
      }
    } else {
      const rank = qsRank(data.qs_quote);

      if (data.qs_url && rank) {
        const page = await captureAsExhibit(ctx.db, ctx.petitionId, {
          url: data.qs_url,
          title: `${target.name} - QS World University Rankings`,
          tags: ["top_of_field", "top_of_field:qs"],
          mustContain: [String(rank)],
          fallbackText: pages.get(data.qs_url),
          quote: data.qs_quote,
          accept: (text) => (quoteOnPage(data.qs_quote, text) ? null : "The ranking is not on the page."),
        });

        if (page.status === "ok") {
          const edition = data.qs_quote.match(/\b(20\d{2})\b/)?.[1];
          values.world_ranking = `#${rank} (QS World University Rankings${edition ? ` ${edition}` : ""})`;
          values.ranking_evidence = page.item.id;
          found = `ranked #${rank} in the QS World University Rankings`;
        } else {
          await askToSave(ctx, target.name, key, "qs", data.qs_url, data.qs_quote, page.reason);
          asked = true;
        }
      }
    }

    await saveRow(ctx.db, ctx.petitionId, ctx.userId, {
      rowId: profile?.id,
      criterionKey: "records",
      tableKey: "institutions",
      values,
      evidenceItemIds: profile?.evidenceItemIds ?? [],
    });
    await ctx.finish(
      key,
      found
        ? `${target.name}: ${found}; page filed.`
        : asked
          ? `${target.name}: the page could not be printed automatically; it is in "Pages for you to save".`
          : `${target.name}: no confirmed Carnegie research-activity classification or QS ranking was found${data.note ? ` (${data.note})` : ""}, so it is not used as a leading institution.`,
    );
  }
}

/** The Carnegie or QS page exists but could not be printed: the user saves it. */
async function askToSave(ctx: JobContext, name: string, key: string, standing: "carnegie" | "qs", url: string, quote: string, why: string): Promise<void> {
  await requestPage(ctx.db, ctx.petitionId, {
    kind: "institution_page",
    criterion: "top_of_field",
    title: standing === "carnegie" ? `${name}: Carnegie Classification page` : `${name}: QS World University Rankings page`,
    url,
    why,
    subjectType: "institution",
    subject: name,
    subjectKey: key,
    needs: [standing],
    quotes: [{ kind: standing, quote, emphasis: [] }],
    extra: { standing },
  });
}
