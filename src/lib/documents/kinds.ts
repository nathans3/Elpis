/**
 * The kinds of document a petitioner uploads, and which kind each upload slot
 * expects. Shared by the server reader (read.ts) and the upload controls,
 * which say "✓ Looks like an employment letter" or warn when the file looks
 * like something else.
 */

export type DocKind =
  | "cv"
  | "employment_letter"
  | "degree_certificate"
  | "uscis_decision"
  | "recommendation_letter"
  | "review_confirmation"
  | "review_invitation"
  | "presentation"
  | "publication"
  | "other";

export const DOC_KINDS: DocKind[] = [
  "cv",
  "employment_letter",
  "degree_certificate",
  "uscis_decision",
  "recommendation_letter",
  "review_confirmation",
  "review_invitation",
  "presentation",
  "publication",
  "other",
];

export const DOC_KIND_LABEL: Record<DocKind, string> = {
  cv: "a CV",
  employment_letter: "an employment letter",
  degree_certificate: "a degree certificate or diploma",
  uscis_decision: "a USCIS decision",
  recommendation_letter: "a recommendation letter",
  review_confirmation: "a manuscript review completion confirmation",
  review_invitation: "an invitation to review a manuscript",
  presentation: "a conference abstract or programme",
  publication: "a research article",
  other: "another kind of document",
};

/** Where each upload's check is kept: inputs["doc_checks"][evidenceId] = JSON. */
export const DOC_CHECKS_KEY = "doc_checks";

/** Parse the stored checks for a petition (bad entries are skipped). */
export function readDocChecks(stored: Record<string, string> | undefined): Record<string, DocCheck> {
  const result: Record<string, DocCheck> = {};

  for (const [id, raw] of Object.entries(stored ?? {})) {
    try {
      const check = JSON.parse(raw) as DocCheck;

      if (check && isDocKind(check.kind)) {
        result[id] = check;
      }
    } catch {
      // ignore
    }
  }

  return result;
}

export type DocMatch = "yes" | "no" | "unsure";

/** What the reader concluded about one uploaded file. */
export interface DocCheck {
  expected: DocKind | null;
  kind: DocKind;
  match: DocMatch;
  /** One sentence for the user. */
  reason: string;
  /** "claude" when Claude read the file, "rules" for the offline reader. */
  by: "claude" | "rules";
  checkedAt: string;
  /** The user chose "Keep anyway" on a mismatch. */
  acknowledged?: boolean;
}

/** Which kind an upload slot expects, by evidence tag or table key. */
const BY_SLOT: Record<string, DocKind> = {
  "records:cv": "cv",
  "records:employment_letter": "employment_letter",
  "records:degree_certificate": "degree_certificate",
  "records:prior_decision": "uscis_decision",
  prior_petitions: "uscis_decision",
  recommendation_letters: "recommendation_letter",
  manuscript_reviews: "review_confirmation",
  "manuscript_reviews:completion_pdf": "review_confirmation",
  "manuscript_reviews:invitation_pdf": "review_invitation",
  presentations: "presentation",
  publications: "publication",
};

export function expectedKindFor(slot: string | undefined | null): DocKind | null {
  return slot ? BY_SLOT[slot] ?? null : null;
}

export function isDocKind(value: unknown): value is DocKind {
  return typeof value === "string" && (DOC_KINDS as string[]).includes(value);
}

/** The line shown under an upload. */
export function docCheckMessage(check: DocCheck): string {
  if (check.match === "yes") {
    return `Looks like ${DOC_KIND_LABEL[check.kind]}.`;
  }

  if (check.match === "no" && check.expected) {
    return `This looks like ${DOC_KIND_LABEL[check.kind]}, not ${DOC_KIND_LABEL[check.expected]}.`;
  }

  return check.reason || "Elpis couldn't confirm what this document is. Please check it.";
}
