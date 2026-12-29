import { affiliationSegments, canonicalCountryName, cleanAffiliation, resolveCountry } from "./country";
import { normalizeText, stripDiacritics } from "./text";

/**
 * Extract the institution (university / institute / hospital ...) from a
 * PubMed affiliation string. Returns "" when no segment clearly names an
 * institution, in which case the user is asked to fill it in.
 */

const SUB_UNIT = /^(?:the\s+)?(?:department|dept\.?|division|section|unit|program|programme|graduate program|laboratory of|lab of|lab\b|group|service|faculty of|school of|college of)\b/i;

/** Ordered by preference: a university beats an institute beats a hospital... */
const PRIORITY: RegExp[] = [
  /\b(?:universit(?:y|e|a|at|eit|et|etet|eta|as|aet)|universida(?:d|de)|uniwersytet|univ\.?)(?![a-z])/i,
  /\b(?:institute|institut|instituto|istituto|institutet|instytut|polytechnic|politecnico)\b/i,
  /\bcollege\b/i,
  /\b(?:hospital|hopital|ospedale|medical cent(?:er|re)|health system|clinic|klinikum|charite)\b/i,
  /\b(?:cent(?:er|re)|centro|zentrum|foundation|laborator(?:y|ies)|academy|agency|council|national institutes? of health|nih)\b/i,
  /\b(?:school|faculty)\b/i,
  // Companies, government bodies and health systems.
  /\b(?:inc|llc|ltd|gmbh|ag|s\.?a|corp(?:oration)?|company|pharmaceuticals?|therapeutics|biosciences?|biotech(?:nology)?|biologics|genentech|ministry|veterans affairs|va medical|health ?care system|healthcare|biobank|consortium|network|society|association)\b/i,
];

/**
 * Multi-campus systems written "University of California, San Diego": the
 * campus is in the next comma segment and is part of the institution name.
 */
const CAMPUS_SYSTEMS: { system: RegExp; campuses: RegExp }[] = [
  {
    system: /^(?:the\s+)?university of california$/i,
    campuses:
      /^(?:berkeley|davis|irvine|los angeles|merced|riverside|san diego|san francisco|santa barbara|santa cruz)$/i,
  },
  {
    system: /^(?:the\s+)?university of texas$/i,
    campuses:
      /^(?:at\s+)?(?:austin|dallas|el paso|arlington|san antonio|tyler|rio grande valley|health science center.*|southwestern medical center|md anderson cancer center|medical branch.*)$/i,
  },
];

export function extractInstitution(rawAffiliation: string): string {
  const segments = affiliationSegments(cleanAffiliation(rawAffiliation ?? ""));

  if (segments.length === 0) {
    return "";
  }

  for (const pattern of PRIORITY) {
    for (const [index, segment] of segments.entries()) {
      const folded = stripDiacritics(segment);

      if (!pattern.test(folded)) {
        continue;
      }

      // "School of Medicine" / "Department of X" are sub-units, never the
      // institution itself; keep looking for the parent organisation.
      if (SUB_UNIT.test(folded)) {
        continue;
      }

      return withCampus(pattern === PRIORITY[0] ? withoutSubUnit(segment) : segment, segments[index + 1]);
    }
  }

  // No keyword: the first segment that is not a department and not a place
  // (a street, city, state, ZIP or country) names the organisation.
  const named = segments.find((segment) => {
    const folded = stripDiacritics(segment);

    return (
      !SUB_UNIT.test(folded) &&
      /[a-z]{3}/i.test(folded) &&
      folded.split(/\s+/).length >= 2 &&
      !/^\d/.test(folded) &&
      !/\b\d{4,}\b/.test(folded) &&
      !canonicalCountryName(segment) &&
      resolveCountry(segment).country === null
    );
  });

  return named ?? "";
}

/**
 * "Emory University School of Medicine" -> "Emory University": the school or
 * department named after a university is part of it, not another institution.
 */
function withoutSubUnit(segment: string): string {
  const trimmed = segment
    .replace(/\s+(?:School|College|Faculty|Department|Dept\.?|Division|Graduate School)\s+of\b.*$/i, "")
    .replace(/\s+(?:Medical School|Medical Center|Medical Centre|Health Sciences? Cent(?:er|re))$/i, "")
    .trim();

  return /universit|univ/i.test(trimmed) ? trimmed.replace(/^Univ\.?\s/i, "University ") : segment;
}

function withCampus(segment: string, next: string | undefined): string {
  if (!next) {
    return segment;
  }

  for (const entry of CAMPUS_SYSTEMS) {
    if (entry.system.test(segment) && entry.campuses.test(next)) {
      return `${segment}, ${next}`;
    }
  }

  return segment;
}

/** Key used to de-duplicate institutions (Table 1-2-1-1). */
export function institutionKey(name: string): string {
  return normalizeText(name)
    .replace(/^the /, "")
    .replace(/\buniv\b/g, "university")
    .trim();
}
