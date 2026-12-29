import type { ApplicantProfile } from "@/lib/drafting/context";

/**
 * The applicant's profile lives in the shared record (criterion_inputs under
 * "records"). Older petitions stored a few of these facts on the user profile
 * or the continued-work inputs; those are used only as fallbacks, so existing
 * petitions keep working.
 */

export interface ApplicantRecord {
  fullName: string;
  addressLine1: string;
  addressLine2: string;
  phone: string;
  email: string;
  field: string;
  employer: string;
  jobTitle: string;
  employmentLetterTitle: string;
  employmentLetterId: string;
  degree: string;
  degreeField: string;
  degreeUniversity: string;
  degreeCountry: string;
  degreeCertificateId: string;
  cvId: string;
  hasRecommendationLetters: boolean;
  priorDecisionId: string;
  priorOfficerId: string;
  /** Every previous decision's PDF, and every officer ID on them. */
  priorDecisionIds: string[];
  priorOfficerIds: string[];
  /** Recommendation letter PDFs (exhibits). */
  recommendationLetterIds: string[];
  /** Logo shown beside quoted USCIS findings (optional upload). */
  uscisLogo: string;
  letterDate: string;
  uscisAddress: string;
}

type Inputs = Record<string, Record<string, string>>;

function pick(...values: (string | undefined | null)[]): string {
  for (const value of values) {
    const trimmed = value?.trim();

    if (trimmed) {
      return trimmed;
    }
  }

  return "";
}

/** "a,b" -> ["a","b"]; falls back to a single legacy value. */
function splitIds(list: string | undefined, single?: string): string[] {
  const values = (list ?? "").split(",").map((value) => value.trim()).filter(Boolean);

  return values.length > 0 ? values : single?.trim() ? [single.trim()] : [];
}

export function resolveApplicantRecord(
  inputs: Inputs,
  userProfile?: { fullName?: string; field?: string } | null,
): ApplicantRecord {
  const records = inputs.records ?? {};
  const legacy = inputs.continued_work ?? {};

  return {
    fullName: pick(records.full_name, userProfile?.fullName, legacy.full_name),
    addressLine1: pick(records.address_line1),
    addressLine2: pick(records.address_line2),
    phone: pick(records.phone),
    email: pick(records.email),
    field: pick(records.field_of_expertise, userProfile?.field, legacy.field),
    employer: pick(records.employer, legacy.employer),
    jobTitle: pick(records.job_title, legacy.job_title),
    employmentLetterTitle: pick(records.employment_letter_title),
    employmentLetterId: pick(records.employment_letter),
    degree: pick(records.degree),
    degreeField: pick(records.degree_field),
    degreeUniversity: pick(records.degree_university),
    degreeCountry: pick(records.degree_country),
    degreeCertificateId: pick(records.degree_certificate),
    cvId: pick(records.cv),
    hasRecommendationLetters: records.has_recommendation_letters === "yes",
    priorDecisionId: pick(records.prior_decision),
    priorOfficerId: pick(records.prior_officer_id),
    priorDecisionIds: splitIds(records.prior_decisions, records.prior_decision),
    priorOfficerIds: splitIds(records.prior_officer_ids, records.prior_officer_id),
    recommendationLetterIds: splitIds(records.recommendation_letters),
    uscisLogo: pick(records.uscis_logo),
    letterDate: pick(records.letter_date),
    uscisAddress: pick(records.uscis_address),
  };
}

/** The short profile the drafting builders use (with safe placeholders). */
export function toApplicantProfile(record: ApplicantRecord): ApplicantProfile {
  return {
    fullName: record.fullName || "The petitioner",
    field: record.field || "the field",
    employer: record.employer || null,
    jobTitle: record.jobTitle || null,
    record,
  };
}

/** "16 September 2024" from "2024-09-16" (day, month name, year). */
export function formatLetterDate(iso: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso.trim());

  if (!match) {
    return iso.trim();
  }

  const months = [
    "January",
    "February",
    "March",
    "April",
    "May",
    "June",
    "July",
    "August",
    "September",
    "October",
    "November",
    "December",
  ];
  const month = months[Number(match[2]) - 1];

  return month ? `${Number(match[3])} ${month} ${match[1]}` : iso.trim();
}
