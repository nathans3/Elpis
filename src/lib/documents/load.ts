import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  getInputs,
  getPetition,
  getProfile,
  listDrafts,
  listEvidence,
  listRows,
} from "@/lib/db/repository";
import { resolveApplicantRecord, toApplicantProfile } from "@/lib/records/profile";
import { serverEnv } from "@/lib/env";
import { figurePathOk, imageInfo } from "@/lib/figures/image";
import { assembleLetter } from "./letter";
import { listImagePaths, type AssembledPetition, type FigureImageData } from "./assemble";
import type { EvidenceItem } from "@/lib/types";
import {
  cachedPageCount,
  exhibitPageRanges,
  exhibitProblemMessage,
  loadExhibitFiles,
  rememberPageCounts,
} from "./exhibits";

/**
 * Load everything the assembler needs and assemble the petition. With
 * `exhibitFiles`, every exhibit PDF is read to number the bundle's pages
 * (export); otherwise page numbers come only from the page-count cache.
 */
export async function loadAssembledPetition(
  db: SupabaseClient,
  userId: string,
  petitionId: string,
  options: { exhibitFiles?: boolean } = {},
): Promise<AssembledPetition | null> {
  const petition = await getPetition(db, petitionId);

  if (!petition) {
    return null;
  }

  const [profile, drafts, evidence, inputs, rows] = await Promise.all([
    getProfile(db, userId),
    listDrafts(db, petitionId),
    listEvidence(db, petitionId),
    getInputs(db, petitionId),
    listRows(db, petitionId),
  ]);
  const record = resolveApplicantRecord(inputs, profile);
  const applicant = toApplicantProfile(record);
  const activeEvidence = evidence.filter((item) => item.deletedAt === null);

  // The letter is always drafted from the current record: the builders are
  // deterministic, so re-drafting here guarantees nothing stale is filed.
  // Saved drafts only contribute their extra (e.g. AI review) warnings.
  const saved = new Map(drafts.map((draft) => [draft.criterionKey, draft]));
  const assembled = assembleLetter({
    title: petition.title,
    applicant,
    inputs,
    rows,
    evidence: activeEvidence,
    extraWarnings: (key) => (saved.get(key)?.warnings ?? []).filter((warning) => warning.level === "info"),
  });

  const withFigures = await attachFigureImages(db, petitionId, assembled);

  return options.exhibitFiles
    ? attachExhibitPages(db, withFigures, activeEvidence)
    : attachCachedExhibitPages(withFigures, activeEvidence);
}

async function attachExhibitPages(
  db: SupabaseClient,
  petition: AssembledPetition,
  evidence: EvidenceItem[],
): Promise<AssembledPetition> {
  const files = await loadExhibitFiles(db, petition.exhibitIndex, evidence);
  rememberPageCounts(files, evidence);
  const problems = files.filter((file) => file.problem).map(exhibitProblemMessage);

  return {
    ...petition,
    exhibitPages: exhibitPageRanges(files),
    exhibitProblems: problems,
    warnings: [
      ...petition.warnings,
      ...problems.map((message) => ({ criterionKey: "records", level: "critical", message })),
    ],
  };
}

/** Show bundle page numbers on screen once every exhibit's page count is known. */
function attachCachedExhibitPages(petition: AssembledPetition, evidence: EvidenceItem[]): AssembledPetition {
  const byId = new Map(evidence.map((item) => [item.id, item]));
  const counts = petition.exhibitIndex.map((exhibit) => cachedPageCount(byId.get(exhibit.evidenceItemId)?.checksum ?? null));

  if (counts.some((count) => count === undefined)) {
    return petition;
  }

  const exhibitPages: AssembledPetition["exhibitPages"] = {};
  let next = 1;

  petition.exhibitIndex.forEach((exhibit, index) => {
    exhibitPages[exhibit.evidenceItemId] = { start: next, end: next + counts[index]! - 1 };
    next += counts[index]!;
  });

  return { ...petition, exhibitPages };
}

/** The exhibit files for the bundle download: the letter's exhibits, in its numbering. */
export async function loadExhibitBundleFiles(db: SupabaseClient, userId: string, petitionId: string) {
  const petition = await loadAssembledPetition(db, userId, petitionId);

  if (!petition) {
    return null;
  }

  const evidence = (await listEvidence(db, petitionId)).filter((item) => item.deletedAt === null);
  const files = await loadExhibitFiles(db, petition.exhibitIndex, evidence);
  rememberPageCounts(files, evidence);

  return files;
}

/**
 * Load the uploaded screenshots the letter shows. An image that is missing,
 * outside this petition's folder, or not a real PNG/JPEG blocks export.
 */
async function attachFigureImages(
  db: SupabaseClient,
  petitionId: string,
  petition: AssembledPetition,
): Promise<AssembledPetition> {
  const figureImages: Record<string, FigureImageData> = {};
  let missing = 0;

  for (const { storagePath, label } of listImagePaths(petition)) {
    if (figureImages[storagePath]) {
      continue;
    }

    const bytes = figurePathOk(petitionId, storagePath)
      ? await db.storage
          .from(serverEnv.evidenceBucket)
          .download(storagePath)
          .then(async ({ data }) => (data ? new Uint8Array(await data.arrayBuffer()) : null))
          .catch(() => null)
      : null;
    const info = bytes ? imageInfo(bytes) : null;

    if (!bytes || !info) {
      missing += 1;
      petition.warnings.push({
        criterionKey: "records",
        level: "critical",
        message: `The image for ${label} could not be loaded. Upload it again in Your record.`,
      });
      continue;
    }

    figureImages[storagePath] = { bytes, ...info };
  }

  return { ...petition, figureImages, missingFigureCount: missing };
}
