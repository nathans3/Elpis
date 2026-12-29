/**
 * Where the user is in the setup steps, so leaving and coming back opens the
 * same step (with typed PMIDs and what the CV gave still there). Stored in
 * criterion_inputs under INTAKE_KEY as plain strings.
 */

export const INTAKE_KEY = "intake";

export const INTAKE_STEPS = ["profile", "publications", "presentations", "manuscript_reviews"] as const;
export type IntakeStep = (typeof INTAKE_STEPS)[number];

export const INTAKE_STEP_LABEL: Record<IntakeStep, string> = {
  profile: "About you",
  publications: "Publications",
  presentations: "Presentations",
  manuscript_reviews: "Manuscript reviews",
};

export interface CvPresentation {
  year: string;
  conference: string;
  venue: string;
  abstract_title: string;
  presentation_type: string;
  award?: string;
}

export interface CvReview {
  year: string;
  journal: string;
  manuscript_title?: string;
}

/** A paper on the CV that PubMed could not match to a PMID. */
export interface CvPaper {
  title: string;
  journal: string;
  year: string;
}

export interface IntakeState {
  step: IntakeStep;
  stage: "entry" | "review";
  /** The PMID box, as typed (not fetched yet). */
  pendingPmids: string;
  cvPmids: string[];
  cvPresentations: CvPresentation[];
  cvReviews: CvReview[];
  cvUnfound: CvPaper[];
  cvInstitutions: string[];
  /** Tables whose CV suggestions were already offered (not offered again). */
  cvUsed: string[];
  completedAt: string;
}

function list<T>(raw: string | undefined): T[] {
  try {
    const value = JSON.parse(raw ?? "[]");

    return Array.isArray(value) ? (value as T[]) : [];
  } catch {
    return [];
  }
}

export function readIntakeState(stored: Record<string, string> | undefined): IntakeState {
  const step = INTAKE_STEPS.includes(stored?.step as IntakeStep) ? (stored!.step as IntakeStep) : "profile";

  return {
    step,
    stage: stored?.stage === "review" ? "review" : "entry",
    pendingPmids: stored?.pending_pmids ?? "",
    cvPmids: list<string>(stored?.cv_pmids),
    cvPresentations: list<CvPresentation>(stored?.cv_presentations),
    cvReviews: list<CvReview>(stored?.cv_reviews),
    cvUnfound: list<CvPaper>(stored?.cv_unfound),
    cvInstitutions: list<string>(stored?.cv_institutions),
    cvUsed: list<string>(stored?.cv_used),
    completedAt: stored?.completed_at ?? "",
  };
}

/** JSON for a list, dropping trailing items so it fits a stored value. */
function capped(items: unknown[], max = 7800): string {
  let count = items.length;
  let json = JSON.stringify(items);

  while (json.length > max && count > 0) {
    count -= 1;
    json = JSON.stringify(items.slice(0, count));
  }

  return json;
}

export function writeIntakeState(state: IntakeState): Record<string, string> {
  return {
    step: state.step,
    stage: state.stage,
    pending_pmids: state.pendingPmids.slice(0, 7800),
    cv_pmids: capped(state.cvPmids),
    cv_presentations: capped(state.cvPresentations),
    cv_reviews: capped(state.cvReviews),
    cv_unfound: capped(state.cvUnfound),
    cv_institutions: capped(state.cvInstitutions),
    cv_used: JSON.stringify(state.cvUsed),
    completed_at: state.completedAt,
  };
}

/**
 * Whether setup is finished. Petitions made before this was tracked count as
 * finished once they have any rows, so their users are not sent back.
 */
export function intakeFinished(stored: Record<string, string> | undefined, rowCount: number): boolean {
  if (stored?.completed_at) {
    return true;
  }

  return !stored?.step && rowCount > 0;
}
