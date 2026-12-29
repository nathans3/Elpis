import { attachFullText } from "./fulltext";
import { petitionerInstitutions, petitionerName } from "@/lib/records/petitioner";
import { OPENALEX_KEY, fetchOpenAlexSummary, openAlexInputs } from "@/lib/metrics/openalex";
import { fillLogos } from "@/lib/figures/fill-logos";
import "server-only";
import { randomUUID } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { EvidenceRow } from "@/lib/types";
import { runAgentJobs } from "@/lib/agents/runner";
import {
  deleteRow,
  getInputs,
  getProfile,
  listRows,
  setInputs,
  upsertRow,
  writeAudit,
} from "@/lib/db/repository";
import { serverEnv } from "@/lib/env";
import { isPmid, normalizePmid } from "@/lib/validation/schemas";
import { capturePagePdf } from "./capture";
import { planPublicationEnrichment } from "./enrich";
import { completeAuthorAffiliations } from "./author-affiliations";
import { createPubmedFetcher, type PubmedArticle, type PubmedFetcher } from "./pubmed";
import {
  applyCandidates,
  newRankingValues,
  RANKING_EVIDENCE_TAG,
  readCandidates,
} from "./rankings";
import {
  autoRankJournal,
  chooseBestRanking,
  journalSearchUrl,
  ScimagoBlockedError,
  type RankingCandidate,
} from "./scimago";
import {
  emptyStatus,
  isLiveRun,
  overallState,
  PIPELINE_LEASE_MS,
  PIPELINE_STATUS_KEY,
  readStatus,
  type PipelineStatus,
} from "./status";
import { storeGeneratedPdf } from "./store";
import { requestPage } from "@/lib/research/page-requests";
import { planProfiles } from "@/lib/records/profiles";
import { planMetrics } from "@/lib/metrics/plan";
import {
  fetchIcite,
  fetchSemanticScholar,
  type IciteRecord,
  type S2Record,
} from "@/lib/metrics/providers";
import { resolveApplicantRecord } from "@/lib/records/profile";
import { normalizeIssn } from "./text";
import { sortRows, uniqueJournals } from "./views";

/**
 * Background publication pipeline, run after intake (and on demand):
 *   1. Table 1-1  unique journals
 *   2. Tables 1-2 / 1-3  PubMed co-author affiliations + grants
 *   3. Scimago ranking per unique journal (+ printed PDF when possible)
 *   4. Re-draft the sections that cite these tables
 *
 * Every step records its state so the user is never blocked: anything that
 * cannot be confirmed is left blank and flagged in the workspace instead.
 */

const OWNER = "authorship";
const SECTIONS_TO_REDRAFT = [
  "authorship",
  "continued_work",
  "original_contributions",
  "top_of_field",
];

const active = new Map<string, Promise<PipelineStatus>>();
const rerunRequested = new Set<string>();

export interface PipelineContext {
  petitionId: string;
  userId: string;
}

async function saveStatus(
  db: SupabaseClient,
  petitionId: string,
  status: PipelineStatus,
): Promise<void> {
  // Each save while processing renews the run's hold on the petition.
  status.leaseUntil = status.state === "processing" ? new Date(Date.now() + PIPELINE_LEASE_MS).toISOString() : undefined;

  // Keep a re-run request another instance stored meanwhile.
  const stored = readStatus((await getInputs(db, petitionId))[PIPELINE_STATUS_KEY]);

  if (stored?.rerunRequested && stored.runId === status.runId) {
    status.rerunRequested = true;
  }

  await setInputs(db, petitionId, PIPELINE_STATUS_KEY, {
    status: JSON.stringify(status),
  });
}

async function storedStatus(db: SupabaseClient, petitionId: string): Promise<PipelineStatus | null> {
  return readStatus((await getInputs(db, petitionId))[PIPELINE_STATUS_KEY]);
}

/**
 * Start (or join) the pipeline for a petition. If a run is already in
 * progress, one more run is queued so the newest data is always processed.
 * The hold is kept in the database (a lease renewed at every step), so a run
 * on another server instance is respected too, and a run that was cut off
 * stops blocking after PIPELINE_LEASE_MS.
 */
export async function startPublicationPipeline(
  db: SupabaseClient,
  ctx: PipelineContext,
): Promise<PipelineStatus> {
  const running = active.get(ctx.petitionId);

  if (running) {
    rerunRequested.add(ctx.petitionId);

    return running;
  }

  const stored = await storedStatus(db, ctx.petitionId);

  if (isLiveRun(stored)) {
    // Running on another instance: ask it to go again with the newest data.
    await setInputs(db, ctx.petitionId, PIPELINE_STATUS_KEY, { status: JSON.stringify({ ...stored!, rerunRequested: true }) });

    return stored!;
  }

  const job = (async () => {
    let status: PipelineStatus;

    do {
      rerunRequested.delete(ctx.petitionId);
      status = await runOnce(db, ctx);

      if (status.rerunRequested) rerunRequested.add(ctx.petitionId);
    } while (rerunRequested.has(ctx.petitionId));

    return status;
  })().finally(() => active.delete(ctx.petitionId));

  active.set(ctx.petitionId, job);

  return job;
}

export function isPipelineRunning(petitionId: string, stored?: PipelineStatus | null): boolean {
  return active.has(petitionId) || isLiveRun(stored ?? null);
}

async function applyRowWrite(
  db: SupabaseClient,
  petitionId: string,
  tableKey: string,
  values: Record<string, string>,
  evidenceItemIds: string[],
  rowId: string | undefined,
  rowIndex: number,
): Promise<EvidenceRow> {
  return upsertRow(db, {
    rowId,
    petitionId,
    criterionKey: OWNER,
    tableKey,
    rowIndex,
    values,
    evidenceItemIds,
  });
}

function nextIndexFor(rows: EvidenceRow[], tableKey: string): () => number {
  let next =
    rows
      .filter((row) => row.tableKey === tableKey)
      .reduce((max, row) => Math.max(max, row.rowIndex), -1) + 1;

  return () => next++;
}

async function runOnce(db: SupabaseClient, ctx: PipelineContext): Promise<PipelineStatus> {
  const { petitionId, userId } = ctx;
  const status = emptyStatus(randomUUID());

  try {
    await saveStatus(db, petitionId, status);

    const [rows, profile, inputs] = await Promise.all([
      listRows(db, petitionId, OWNER),
      getProfile(db, userId),
      getInputs(db, petitionId),
    ]);
    const publications = sortRows(rows.filter((row) => row.tableKey === "publications"));
    const authorRows = rows.filter((row) => row.tableKey === "publication_authors");
    const grantRows = rows.filter((row) => row.tableKey === "publication_grants");
    const rankingRows = rows.filter((row) => row.tableKey === "journal_rankings");
    const discipline = inputs[OWNER]?.discipline_area?.trim() ?? "";
    // The name from "About you" first (it is what the letter prints).
    const clientName = petitionerName(inputs, profile?.fullName ?? "");
    const clientHints = petitionerInstitutions(inputs);

    // 1. Unique journals (Table 1-1) ---------------------------------------
    const journals = uniqueJournals(publications);
    status.steps.journals = {
      state: "done",
      message: `${publications.length} publication${publications.length === 1 ? "" : "s"} in ${journals.length} journal${journals.length === 1 ? "" : "s"}`,
    };
    await saveStatus(db, petitionId, status);

    // 2. PubMed enrichment (Tables 1-2, 1-3) -------------------------------
    status.steps.pubmed = { state: "processing" };
    await saveStatus(db, petitionId, status);

    const pmids = publications
      .map((row) => normalizePmid(row.values.pmid ?? ""))
      .filter(isPmid);
    let articles: Map<string, PubmedArticle> | null = new Map();

    if (pmids.length > 0 && serverEnv.pubmedProvider !== "off") {
      const fetcher: PubmedFetcher = createPubmedFetcher(serverEnv.pubmedApiKey);

      try {
        articles = await fetcher(pmids);
      } catch (error) {
        console.error("pipeline.pubmed_failed", error instanceof Error ? error.message : error);
        articles = null;
      }

      // Older PubMed records leave most co-authors without an affiliation:
      // complete them from OpenAlex and Europe PMC before the table is built.
      if (articles) {
        try {
          await completeAuthorAffiliations(articles);
        } catch (error) {
          console.error("pipeline.affiliations_failed", error instanceof Error ? error.message : error);
        }
      }
    }

    const plan = planPublicationEnrichment({
      publications,
      authorRows,
      grantRows,
      articles,
      clientName,
      clientHints,
    });

    for (const rowId of plan.deletes) {
      await deleteRow(db, rowId);
    }

    const nextAuthorIndex = nextIndexFor(rows, "publication_authors");
    const nextGrantIndex = nextIndexFor(rows, "publication_grants");
    const byId = new Map(rows.map((row) => [row.id, row]));

    for (const write of plan.writes) {
      const existing = write.rowId ? byId.get(write.rowId) : undefined;
      const rowIndex =
        existing?.rowIndex ??
        (write.tableKey === "publication_authors" ? nextAuthorIndex() : nextGrantIndex());

      await applyRowWrite(
        db,
        petitionId,
        write.tableKey,
        write.values,
        existing?.evidenceItemIds ?? [],
        write.rowId,
        rowIndex,
      );
    }

    status.publications = plan.results;
    const flagged = plan.results.filter((result) =>
      ["invalid_pmid", "not_found", "mismatch"].includes(result.status),
    ).length;
    const matched = plan.results.filter((result) => result.status === "matched").length;
    // Matched papers where the petitioner could not be found among the authors.
    const unnamed = plan.results.filter((result) => result.status === "matched" && result.clientPosition === undefined).length;

    if (serverEnv.pubmedProvider === "off") {
      status.steps.pubmed = { state: "skipped", message: "PubMed lookup is turned off." };
    } else if (articles === null) {
      status.steps.pubmed = {
        state: "failed",
        message: "PubMed could not be reached. Existing rows were kept; re-run later.",
      };
    } else if (pmids.length === 0) {
      status.steps.pubmed = {
        state: publications.length > 0 ? "needs_review" : "skipped",
        message: "No PMIDs entered yet. Add each paper’s PMID in Your record → Publications, or enter co-authors and funding by hand.",
      };
    } else {
      status.steps.pubmed = {
        // Collaborator affiliations are kept internally (not a table the user
        // fills), so their gaps are not reported here as work for the user.
        state: flagged > 0 || unnamed > 0 ? "needs_review" : "done",
        message: `${matched} of ${publications.length} publications matched on PubMed${
          flagged > 0 ? `; ${flagged} need a PMID check` : ""
        }${
          unnamed > 0 ? `; in ${unnamed} you were not found among the authors — set “My place in the author list” in Your record → Publications` : ""
        }.`,
      };
    }

    await saveStatus(db, petitionId, status);

    // 2a. Open-access PDFs for papers added since the intake ---------------
    if (articles !== null) {
      await attachFullText(db, petitionId).catch(() => []);
    }

    // 2b. Shared profiles (journals, publishers, employer institution) -------
    // Uses every table of the petition (reviews and boards live elsewhere).
    const allRows = await listRows(db, petitionId);
    const profilePlan = planProfiles({
      rows: allRows,
      employer: resolveApplicantRecord(inputs, profile).employer,
      issnsByJournal: plan.issnsByJournal,
    });

    for (const rowId of profilePlan.deletes) {
      await deleteRow(db, rowId);
    }

    const profileIndex = {
      journal_profiles: nextIndexFor(allRows, "journal_profiles"),
      publisher_profiles: nextIndexFor(allRows, "publisher_profiles"),
      institutions: nextIndexFor(allRows, "institutions"),
    };
    const allById = new Map(allRows.map((row) => [row.id, row]));

    for (const write of profilePlan.writes) {
      const existing = write.rowId ? allById.get(write.rowId) : undefined;

      await upsertRow(db, {
        rowId: write.rowId,
        petitionId,
        criterionKey: "records",
        tableKey: write.tableKey,
        rowIndex: existing?.rowIndex ?? profileIndex[write.tableKey](),
        values: write.values,
        evidenceItemIds: existing?.evidenceItemIds ?? [],
      });
    }

    // 2c. Citation metrics (iCite RCR/citations, Semantic Scholar) --------
    status.steps.metrics = { state: "processing" };
    await saveStatus(db, petitionId, status);

    const metricRows = allRows.filter((row) => row.tableKey === "publication_metrics");
    const nobelRows = allRows.filter((row) => row.tableKey === "nobel_papers");
    const metricPmids = [
      ...pmids,
      ...nobelRows.map((row) => normalizePmid(row.values.pmid ?? "")).filter(isPmid),
    ];
    let icite: Map<string, IciteRecord> | null = new Map();
    let s2: Map<string, S2Record> | null = new Map();

    if (metricPmids.length > 0) {
      icite = await fetchIcite(metricPmids).catch(() => null);
      s2 = await fetchSemanticScholar(metricPmids).catch(() => null);
    }

    const metricsPlan = planMetrics({
      publications,
      metricRows,
      nobelRows,
      icite,
      s2,
      today: new Date().toISOString().slice(0, 10),
      // Only papers PubMed confirmed (title + year) get fetched metrics. When
      // PubMed was unreachable this run, keep trusting earlier matches.
      confirmedPubIds:
        status.publications && status.publications.some((result) => result.status !== "fetch_failed")
          ? new Set(status.publications.filter((result) => result.status === "matched").map((result) => result.pubRowId))
          : undefined,
    });

    for (const rowId of metricsPlan.deletes) {
      await deleteRow(db, rowId);
    }

    const nextMetricIndex = nextIndexFor(allRows, "publication_metrics");

    for (const write of metricsPlan.writes) {
      const existing = write.rowId ? allById.get(write.rowId) : undefined;

      await upsertRow(db, {
        rowId: write.rowId,
        petitionId,
        criterionKey: write.tableKey === "nobel_papers" ? "major_significance" : OWNER,
        tableKey: write.tableKey,
        rowIndex: existing?.rowIndex ?? nextMetricIndex(),
        values: write.values,
        evidenceItemIds: existing?.evidenceItemIds ?? [],
      });
    }

    const unreachable = [icite === null ? "NIH iCite" : "", s2 === null ? "Semantic Scholar" : ""].filter(Boolean);
    status.steps.metrics =
      metricPmids.length === 0
        ? { state: "skipped", message: "Needs PMIDs: add them to your publications to fetch citation metrics." }
        : unreachable.length > 0
          ? {
              state: "needs_review",
              message: `${unreachable.join(" and ")} could not be reached; existing values were kept.`,
            }
          : { state: "done", message: `Citation metrics updated for ${metricPmids.length} PMID${metricPmids.length === 1 ? "" : "s"}.` };

    // Who cites the work (OpenAlex): numbers for IV.B2 and citing papers to
    // suggest for IV.B3. Only papers PubMed confirmed; never blocks the run.
    const confirmedPmids = publications
      .filter((pub) => (status.publications ?? []).some((result) => result.pubRowId === pub.id && result.status === "matched"))
      .map((pub) => normalizePmid(pub.values.pmid ?? ""))
      .filter(isPmid);

    if (serverEnv.openalexProvider !== "off" && confirmedPmids.length > 0) {
      try {
        const summary = await fetchOpenAlexSummary(confirmedPmids);
        await setInputs(db, petitionId, OPENALEX_KEY, openAlexInputs(summary));
      } catch (error) {
        console.error("pipeline.openalex", error instanceof Error ? error.message : error);
      }
    }

    await saveStatus(db, petitionId, status);

    // 3. Scimago rankings ---------------------------------------------------
    status.steps.rankings = { state: "processing" };
    await saveStatus(db, petitionId, status);

    const nextRankingIndex = nextIndexFor(rows, "journal_rankings");
    const rankingByKey = new Map(rankingRows.map((row) => [row.values.journal_key ?? "", row]));
    // Rank every journal the petitioner published in (VI.D) or reviewed for (VI.F).
    const rankable = [...journals];

    for (const reviewed of uniqueJournals(
      allRows
        .filter((row) => row.tableKey === "manuscript_reviews")
        .map((row) => ({ ...row, tableKey: "publications" })),
    )) {
      if (!rankable.some((journal) => journal.key === reviewed.key)) {
        rankable.push(reviewed);
      }
    }

    const journalKeys = new Set(rankable.map((journal) => journal.key));
    let needInput = 0;
    let needPrintout = 0;

    for (const journal of rankable) {
      const existing = rankingByKey.get(journal.key);
      const issns = [
        ...new Set([
          ...(plan.issnsByJournal[journal.key] ?? []),
          ...(existing?.values.issn ? [normalizeIssn(existing.values.issn)] : []),
        ]),
      ].filter(Boolean);

      const state = await rankJournal(db, {
        petitionId,
        journal: { key: journal.key, name: journal.name, issns },
        existing,
        discipline,
        rowIndex: existing?.rowIndex ?? nextRankingIndex(),
      });

      if (state === "needs_printout") {
        needPrintout += 1;
      } else if (state !== "ok") {
        needInput += 1;
      }
    }

    // Rankings for journals no longer in Table 1 are removed only when the
    // pipeline created them and no evidence is attached.
    for (const row of rankingRows) {
      const key = row.values.journal_key ?? "";

      if (!journalKeys.has(key) && row.values.source === "pipeline" && row.evidenceItemIds.length === 0) {
        await deleteRow(db, row.id);
      }
    }

    status.rankingsNeedingInput = needInput;
    const ranked = rankable.length - needInput;
    status.steps.rankings = {
      state: needInput + needPrintout > 0 ? "needs_review" : rankable.length > 0 ? "done" : "skipped",
      message:
        rankable.length === 0
          ? "No journals yet."
          : needInput + needPrintout === 0
            ? `All ${rankable.length} journals ranked with evidence.`
            : [
                `${ranked} of ${rankable.length} journals ranked.`,
                needPrintout > 0 ? `${needPrintout} still need the printed Scimago page attached.` : "",
                needInput > 0
                  ? `Scimago could not be read automatically for ${needInput}: open Top of the field → Publication in top-ranking journals and follow the 2 steps for each.`
                  : "",
              ]
                .filter(Boolean)
                .join(" "),
    };
    await saveStatus(db, petitionId, status);

    // 4. Drafts ---------------------------------------------------------------
    status.steps.drafts = { state: "processing" };
    await saveStatus(db, petitionId, status);

    for (const criterionKey of SECTIONS_TO_REDRAFT) {
      await runAgentJobs(db, { petitionId, userId, criterionKey, scope: "section" });
    }

    status.steps.drafts = { state: "done", message: "Sections re-drafted from the latest tables." };

    // Logos for the letter (journals, outlets, institutions, USCIS). Never
    // blocks the run: a logo that is not found is simply left for the user.
    if (serverEnv.logoLookup !== "off") {
      await fillLogos(db, petitionId, { onlyNew: true }).catch((error) =>
        console.error("pipeline.logos", error instanceof Error ? error.message : error),
      );
    }
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    console.error("pipeline.failed", reason);
    let first = true;

    for (const step of Object.values(status.steps)) {
      if (step.state === "processing" || step.state === "idle") {
        step.state = "failed";
        // The step that broke says why; later ones say they were not reached.
        step.message = first ? `Failed: ${reason}` : step.message ?? "Stopped because an earlier step failed.";
        first = false;
      }
    }
  }

  status.state = overallState(status.steps);
  status.finishedAt = new Date().toISOString();
  await saveStatus(db, petitionId, status).catch((error) =>
    console.error("pipeline.status_save_failed", error instanceof Error ? error.message : error),
  );
  await writeAudit(db, {
    petitionId,
    actorId: userId,
    action: "pipeline.run",
    detail: {
      runId: status.runId,
      state: status.state,
      steps: Object.fromEntries(
        Object.entries(status.steps).map(([key, step]) => [key, step.state]),
      ),
    },
  });

  return status;
}

/** Rank one journal; returns the resulting row status. */
async function rankJournal(
  db: SupabaseClient,
  input: {
    petitionId: string;
    journal: { key: string; name: string; issns: string[] };
    existing: EvidenceRow | undefined;
    discipline: string;
    rowIndex: number;
  },
): Promise<string> {
  const { existing, journal, discipline, petitionId } = input;
  const fresh = newRankingValues(journal);
  const base: Record<string, string> = existing
    ? { ...fresh, ...existing.values }
    : fresh;

  if (!base.issn && fresh.issn) {
    base.issn = fresh.issn;
  }

  const candidates = readCandidates(existing ?? null);
  const userOwned =
    existing && (existing.values.source === "user" || candidates.some((c) => c.method !== "auto"));

  // Rows the user completed (CSV/manual) or that are already filed with
  // evidence are only re-evaluated (e.g. after a discipline change).
  if (existing && (userOwned || existing.values.status === "ok")) {
    const next = applyCandidates(base, candidates, discipline, {
      status: (existing.values.status as "needs_input") || "needs_input",
      note: existing.values.note,
      url: existing.values.scimago_url,
    });

    await upsertRow(db, {
      rowId: existing.id,
      petitionId,
      criterionKey: OWNER,
      tableKey: "journal_rankings",
      rowIndex: input.rowIndex,
      values: next.values,
      evidenceItemIds: next.evidenceItemIds.length > 0 ? next.evidenceItemIds : existing.evidenceItemIds,
    });

    return next.values.status ?? "needs_input";
  }

  let result: ReturnType<typeof applyCandidates>;

  if (serverEnv.rankingProvider === "off") {
    result = applyCandidates(base, candidates, discipline, {
      status: "blocked",
      note: "Automatic Scimago lookup is turned off. Upload the ranking export and printed page.",
      url: journalSearchUrl({ issn: base.issn, name: journal.name }),
    });
  } else {
    try {
      const auto = await autoRankJournal({ name: journal.name, issns: journal.issns });
      let captureNote = "";
      let merged: RankingCandidate[] = auto.candidates;
      const best = chooseBestRanking(merged, discipline);

      if (best && best.url && serverEnv.rankingCapture !== "off") {
        const capture = await capturePagePdf(best.url, {
          mustContain: [best.listTitle ?? journal.name, String(best.total)],
        });

        if (capture.status !== "ok") {
          captureNote = "The rank was found, but the Scimago page could not be printed automatically. Open the link, save the page as PDF and attach it.";
        }

        if (capture.status === "ok") {
          const item = await storeGeneratedPdf(db, {
            petitionId,
            bytes: capture.bytes,
            title: `Scimago ranking: ${journal.name} — ${best.category} (${best.year})`,
            criterionKeys: [RANKING_EVIDENCE_TAG],
            researchMeta: {
              sourceUrl: best.url,
              resolvedDomain: "scimagojr.com",
              officialDomainVerified: true,
              retrievedAt: capture.capturedAt,
              quote: "",
              emphasisPhrase: null,
              query: null,
            },
          });
          merged = merged.map((c) => (c === best ? { ...c, evidenceItemId: item.id } : c));
        }
      }

      result = applyCandidates(base, merged, discipline, {
        status: auto.status === "not_found" ? "not_found" : "needs_input",
        note: auto.note,
      });

      if (captureNote && result.values.status === "needs_printout") {
        result.values.note = captureNote;
      }
    } catch (error) {
      const blocked = error instanceof ScimagoBlockedError;
      result = applyCandidates(base, candidates, discipline, {
        status: "blocked",
        note: blocked
          ? "Scimago asked for a human verification, so it could not be read automatically. Open the link, download the category ranking and print the page, then upload both."
          : "Scimago could not be read automatically. Upload the ranking export and printed page.",
        url: journalSearchUrl({ issn: base.issn, name: journal.name }),
      });
    }
  }

  const saved = await upsertRow(db, {
    rowId: existing?.id,
    petitionId,
    criterionKey: OWNER,
    tableKey: "journal_rankings",
    rowIndex: input.rowIndex,
    values: { ...result.values, source: base.source || "pipeline" },
    evidenceItemIds: result.evidenceItemIds,
  });

  await askForScimagoPage(db, petitionId, journal, saved);

  return result.values.status ?? "needs_input";
}

/**
 * Scimago blocked the lookup or the printout: put it on "Pages for you to
 * save". With the rank known only the printed category page is missing;
 * without it the user downloads the category export in the ranking panel.
 */
async function askForScimagoPage(db: SupabaseClient, petitionId: string, journal: { key: string; name: string }, row: EvidenceRow): Promise<void> {
  const status = row.values.status;
  const common = { criterion: "top_of_field", subjectType: "journal", subject: journal.name, subjectKey: journal.key, needs: [], quotes: [], why: row.values.note || "Scimago blocks automated access." };

  if (status === "needs_printout" && row.values.scimago_url) {
    await requestPage(db, petitionId, {
      ...common,
      kind: "scimago_page",
      title: `Scimago ranking page: ${row.values.category} (${row.values.year}), ${journal.name} at #${row.values.rank} of ${row.values.total}`,
      url: row.values.scimago_url,
      extra: { ranking_row_id: row.id, total: row.values.total ?? "", category: row.values.category ?? "" },
    }).catch(() => undefined);
  } else if (status === "blocked" && row.values.scimago_url) {
    await requestPage(db, petitionId, {
      ...common,
      kind: "scimago_export",
      title: `Scimago ranking of ${journal.name}: category export and printed page`,
      url: row.values.scimago_url,
      extra: { ranking_row_id: row.id },
    }).catch(() => undefined);
  }
}
