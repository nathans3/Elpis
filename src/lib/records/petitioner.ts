/**
 * Who the petitioner is, for finding them among a paper's authors. One source
 * of truth for the intake and the pipeline: the name entered in "About you"
 * (records.full_name) first, then older places a name may have been kept.
 */

type Inputs = Record<string, Record<string, string> | undefined>;

export function petitionerName(inputs: Inputs, profileName = ""): string {
  return (
    inputs.records?.full_name?.trim() ||
    inputs.continued_work?.full_name?.trim() ||
    profileName.trim() ||
    ""
  );
}

/** Institutions the petitioner is known to have worked or studied at. */
export function petitionerInstitutions(inputs: Inputs): string[] {
  const records = inputs.records ?? {};
  let fromCv: string[] = [];

  try {
    fromCv = JSON.parse(inputs.intake?.cv_institutions ?? "[]") as string[];
  } catch {
    fromCv = [];
  }

  return [...new Set([records.employer ?? "", records.degree_university ?? "", ...fromCv].map((value) => value.trim()).filter(Boolean))];
}
