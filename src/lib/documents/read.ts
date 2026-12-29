import "server-only";
import { askBridge, bridgeEnabled } from "@/lib/ai/bridge";
import Anthropic from "@anthropic-ai/sdk";
import { z } from "zod/v4";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { claudeModel, claudeReadingEnabled } from "@/lib/ai/claude";
import { extractPdfText } from "@/lib/quotes/verify";
import { resolveCountry } from "@/lib/pipeline/country";
import { DOC_KINDS, DOC_KIND_LABEL, type DocCheck, type DocKind } from "./kinds";

/**
 * Reads an uploaded PDF: what kind of document it is, whether that is the kind
 * the upload slot expects, and the facts it carries (a CV's name, PMIDs and
 * degree; a USCIS decision's officer ID and receipt number; a letter's
 * writer). Everything returned is a suggestion the user confirms; nothing goes
 * into the petition letter unconfirmed.
 *
 * With Claude configured (AI_PROVIDER=anthropic) the PDF itself is sent to
 * Claude, which also reads scans. Otherwise deterministic rules read the text
 * layer.
 */

export interface DocPresentation {
  year: string;
  conference: string;
  venue: string;
  abstract_title: string;
  presentation_type: "" | "poster" | "talk";
  award: string;
}

export interface DocReview {
  year: string;
  journal: string;
  manuscript_title: string;
}

export interface DocPublication {
  title: string;
  journal: string;
  year: string;
  pmid: string;
  doi: string;
}

export interface DocPerson {
  name: string;
  title: string;
  institution: string;
}

export interface DocFields {
  /** Profile values keyed by PROFILE_INPUTS id (CV). */
  profile: Record<string, string>;
  pmids: string[];
  dois: string[];
  pmcids: string[];
  presentations: DocPresentation[];
  reviews: DocReview[];
  /** Every paper listed on a CV, with whatever identifiers it shows. */
  publications: DocPublication[];
  /** CV papers PubMed could not match to a PMID (filled by the upload route). */
  unfoundPublications: DocPublication[];
  /** People listed as references on a CV (likely recommendation letter writers). */
  references: DocPerson[];
  /** Institutions named on a CV (used to recognise the petitioner on papers). */
  institutions: string[];
  /** Every position on a CV, current and past (VI.A employment). */
  positions: DocPosition[];
  /** Recommendation letter writer. */
  writer: DocPerson;
  /** USCIS decision. */
  decision: { officer_id: string; receipt_number: string; decision_date: string; form: string; outcome: string };
  /** Employment letter. */
  employment: { employer: string; job_title: string; start_date: string; letter_title: string; signer: string };
  /** Manuscript review invitation or completion confirmation. */
  review: { journal: string; year: string; manuscript_title: string; completed: "" | "yes" | "no" };
  /** Conference abstract, programme page or award certificate. */
  presentation: DocPresentationEvidence;
}

export interface DocPosition {
  employer: string;
  title: string;
  /** "YYYY" or "YYYY-MM", or "". */
  start: string;
  end: string;
  country: string;
  current: boolean;
}

export interface DocPresentationEvidence {
  conference: string;
  year: string;
  venue: string;
  abstract_title: string;
  presentation_type: "" | "poster" | "talk";
  abstract_published: "" | "yes" | "no";
  award: string;
  /** The award sentence, copied word for word. */
  award_quote: string;
  award_emphasis: string[];
}

export interface DocReading {
  check: DocCheck;
  fields: DocFields;
}

export function emptyFields(): DocFields {
  return {
    profile: {},
    pmids: [],
    dois: [],
    pmcids: [],
    presentations: [],
    reviews: [],
    publications: [],
    unfoundPublications: [],
    references: [],
    institutions: [],
    positions: [],
    writer: { name: "", title: "", institution: "" },
    decision: { officer_id: "", receipt_number: "", decision_date: "", form: "", outcome: "" },
    employment: { employer: "", job_title: "", start_date: "", letter_title: "", signer: "" },
    review: { journal: "", year: "", manuscript_title: "", completed: "" },
    presentation: { conference: "", year: "", venue: "", abstract_title: "", presentation_type: "", abstract_published: "", award: "", award_quote: "", award_emphasis: [] },
  };
}

// ---------------------------------------------------------------------------
// Offline rules
// ---------------------------------------------------------------------------

/** Weighted phrases per kind; matched case-insensitively against the text. */
const SIGNALS: Record<Exclude<DocKind, "other">, [RegExp, number][]> = {
  cv: [
    [/curriculum vitae/i, 6],
    [/\bresume\b|\brésumé\b/i, 3],
    [/\beducation\b/i, 2],
    [/\bpublications\b/i, 2],
    [/\b(professional|research) experience\b/i, 2],
    [/\bpresentations\b|\babstracts\b/i, 1],
    [/\bawards\b|\bhonors\b/i, 1],
    [/\bpeer review(er)?\b|\bjournal review/i, 1],
    [/\bskills\b|\breferences\b/i, 1],
  ],
  employment_letter: [
    [/\bemploy(ed|ment|ee)\b/i, 3],
    [/\b(offer|appointment) letter\b|\bletter of (offer|appointment|employment)\b/i, 4],
    [/\bposition (of|as)\b|\bappointed (as|to)\b/i, 3],
    [/\bsalary\b|\bcompensation\b|\bper annum\b|\bannual (base )?salary\b/i, 3],
    [/\bstart(ing)? date\b|\beffective date\b|\bsince \w+ \d{4}\b/i, 2],
    [/\bhuman resources\b|\bhr department\b/i, 2],
    [/\bfull[- ]time\b/i, 2],
    [/\bverif(y|ication) of employment\b|\bthis is to certify that\b/i, 3],
  ],
  degree_certificate: [
    [/\bdiploma\b/i, 3],
    [/\bconferred\b/i, 4],
    [/\b(degree|title) of\b/i, 3],
    [/\bdoctor of philosophy\b|\bmaster of\b|\bbachelor of\b|\bdoctor of medicine\b/i, 3],
    [/\bhas (satisfactorily )?completed\b|\bin recognition of\b/i, 2],
    [/\bregistrar\b|\bboard of (trustees|regents)\b|\bchancellor\b/i, 2],
    [/\btranscript\b/i, 1],
  ],
  uscis_decision: [
    [/u\.?s\.? citizenship and immigration services|\buscis\b/i, 4],
    [/\bi-?140\b|\bi-?797\b/i, 4],
    [/\bpetition(er)?\b/i, 1],
    [/\b(approval|denial) notice\b|\bnotice of (decision|intent to deny)\b|\brequest for evidence\b/i, 4],
    [/\breceipt (number|#)\b/i, 3],
    [/\b(denied|approved|decision)\b/i, 2],
    [/\b8 c\.?f\.?r\.?\b|\bextraordinary ability\b|\bnational interest waiver\b/i, 2],
  ],
  recommendation_letter: [
    [/\brecommend(ation)?\b|\bin support of\b|\bsupport (the|his|her|their) petition\b/i, 4],
    [/\bto whom it may concern\b|\bdear (sir|madam|officer|immigration)\b/i, 3],
    [/\bi have known\b|\bi am writing\b|\bit is my pleasure\b/i, 3],
    [/\bsincerely\b|\byours (truly|faithfully)\b|\bbest regards\b/i, 2],
    [/\bextraordinary ability\b|\beb-?1a?\b/i, 2],
    [/\bprofessor\b|\bdirector\b|\bchair\b/i, 1],
  ],
  review_confirmation: [
    [/\bthank you for (reviewing|your review)\b/i, 5],
    [/\breviewer\b/i, 3],
    [/\bmanuscript\b/i, 3],
    [/\bpeer[- ]review\b/i, 2],
    [/\b(review|reviewer) (invitation|certificate|record|history)\b/i, 4],
    [/\beditor(ial)?\b/i, 1],
  ],
  review_invitation: [
    [/\b(invite|invitation) (you )?to review\b|\binvited to review\b/i, 6],
    [/\bwould you be (willing|able) to review\b|\bagree to review\b|\baccept (this )?invitation\b/i, 4],
    [/\bmanuscript\b/i, 2],
    [/\breviewer\b/i, 1],
  ],
  presentation: [
    [/\babstract\b/i, 2],
    [/\b(annual )?(meeting|conference|symposium|congress)\b/i, 3],
    [/\bposter\b|\boral presentation\b|\bsession\b/i, 3],
    [/\bprogram(me)?\b|\bproceedings\b/i, 2],
  ],
  publication: [
    [/\babstract\b/i, 2],
    [/\bintroduction\b/i, 2],
    [/\b(materials and )?methods\b/i, 2],
    [/\bresults\b/i, 2],
    [/\bdiscussion\b/i, 2],
    [/\breferences\b/i, 1],
    [/\bdoi:?\s*10\.\d{4,9}\//i, 3],
    [/\bcorresponding author\b|\breceived:? .{0,30}accepted\b/i, 2],
  ],
};

function score(text: string): { kind: DocKind; best: number } {
  const scores = (Object.keys(SIGNALS) as Exclude<DocKind, "other">[]).map((kind) => ({
    kind,
    value: SIGNALS[kind].reduce((total, [pattern, weight]) => total + (pattern.test(text) ? weight : 0), 0),
  }));

  scores.sort((a, b) => b.value - a.value);

  const top = scores[0]!;

  return { kind: top.value >= 5 ? top.kind : "other", best: top.value };
}

function scoreOf(text: string, kind: DocKind): number {
  return kind === "other" ? 0 : SIGNALS[kind].reduce((total, [pattern, weight]) => total + (pattern.test(text) ? weight : 0), 0);
}

const unique = (values: string[]) => [...new Set(values.map((value) => value.trim()).filter(Boolean))];

/** USCIS officer IDs look like XM0000 (two or three capitals, then digits). */
export function findOfficerId(text: string): string {
  const near = text.match(/(?:officer|adjudicat\w*|signed|director)[^\n]{0,80}?\b([A-Z]{2,3}\d{3,5})\b/);

  if (near) {
    return near[1]!;
  }

  const tail = text.slice(Math.floor(text.length * 0.6));
  const candidates = tail.match(/\b[A-Z]{2,3}\d{3,5}\b/g) ?? [];
  // Avoid receipt numbers (three letters, ten digits) and form names.
  const id = candidates.find((value) => !/^I\d/.test(value));

  return id ?? "";
}

/**
 * PMIDs written without a "PMID" label: inside a Publications section, a
 * line (or reference) that ends with a bare 7-8 digit number, or "PubMed ID".
 */
function barePublicationPmids(text: string): string[] {
  const all = lines(text);
  const start = all.findIndex((line) => /^(selected |peer[- ]reviewed |refereed )?(publications|journal articles|research articles|bibliography)\b/i.test(line));

  if (start < 0) {
    return [];
  }

  const found: string[] = [];

  for (const line of all.slice(start + 1)) {
    if (/^(presentations|abstracts|grants|funding|awards|honou?rs|teaching|service|references|patents|skills|education)\b/i.test(line)) {
      break;
    }

    // DOIs, PMCIDs, URLs and page ranges carry digits that are not PMIDs.
    const clean = line
      .replace(/\b10\.\d{4,9}\/\S+/g, " ")
      .replace(/\bPMC\d+/gi, " ")
      .replace(/https?:\/\/\S+/g, " ")
      .replace(/\b\d+\s*[-–]\s*\d+\b/g, " ");
    const labelled = clean.match(/\bPub ?Med(?: ID)?[:\s#]*(\d{6,9})\b/i);
    const trailing = clean.match(/(?:^|[\s;(\[])(\d{7,8})[)\].;]*\s*$/);
    const value = labelled?.[1] ?? trailing?.[1];

    // A bare number that is not a year range, page range or volume.
    if (value && !/^(19|20)\d{2}$/.test(value)) {
      found.push(value);
    }
  }

  return found;
}

export function findIdentifiers(text: string): { pmids: string[]; dois: string[]; pmcids: string[] } {
  const pmids = [...[...text.matchAll(/\bPMID[:\s#]*\s*(\d{6,9})\b/gi)].map((match) => match[1]!), ...barePublicationPmids(text)];
  const pmcids = [...text.matchAll(/\b(PMC\d{5,9})\b/g)].map((match) => match[1]!);
  const dois = [...text.matchAll(/\b(10\.\d{4,9}\/[^\s"<>,;]+)/g)].map((match) => match[1]!.replace(/[.)\]]+$/, ""));

  return { pmids: unique(pmids), dois: unique(dois.map((doi) => doi.toLowerCase())), pmcids: unique(pmcids) };
}

const MONTHS = "January|February|March|April|May|June|July|August|September|October|November|December";

function isoDate(text: string): string {
  const long = text.match(new RegExp(`\\b(${MONTHS})\\s+(\\d{1,2}),?\\s+(\\d{4})\\b`));

  if (long) {
    const month = MONTHS.split("|").indexOf(long[1]!) + 1;

    return `${long[3]}-${String(month).padStart(2, "0")}-${long[2]!.padStart(2, "0")}`;
  }

  const numeric = text.match(/\b(\d{1,2})\/(\d{1,2})\/(\d{4})\b/);

  return numeric ? `${numeric[3]}-${numeric[1]!.padStart(2, "0")}-${numeric[2]!.padStart(2, "0")}` : "";
}

function lines(text: string): string[] {
  return text
    .split(/\n+/)
    .map((line) => line.replace(/\s+/g, " ").trim())
    .filter(Boolean);
}

/** A person's name: 2-4 capitalised words, no digits, not a heading. */
function looksLikeName(line: string): boolean {
  const cleaned = line.replace(/,?\s*(Ph\.?D\.?|M\.?D\.?|M\.?Sc?\.?|MPH|DPhil)\b\.?/g, "").trim();

  if (/\d|@|curriculum|vitae|resume|university|department|institute/i.test(cleaned)) {
    return false;
  }

  const words = cleaned.split(" ");

  return words.length >= 2 && words.length <= 4 && words.every((word) => /^[A-ZÀ-Ý][\p{L}'.-]*$/u.test(word));
}

function stripDegrees(name: string): string {
  return name.replace(/,?\s*(Ph\.?D\.?|M\.?D\.?|M\.?Sc?\.?|MPH|DPhil)\b\.?/g, "").trim();
}

const ORG = /universit|institut|college|school|hospital|center|centre|laborator|foundation|clinic|inc\b|ltd\b|corporation/i;
const DATES = /\(?\b(?:19|20)\d{2}\b(?:\s*[-–—]\s*(?:(?:19|20)\d{2}|present|current|now))?\)?/gi;

/**
 * Positions under the CV's experience heading (offline rules): each line
 * "Title, Employer, City (2019 – present)" up to the next section heading.
 */
export function readPositionsRules(all: string[]): DocPosition[] {
  const heading = all.findIndex((line) => /^(professional |research |academic )?(experience|employment|appointments|positions)\b/i.test(line.trim()));

  if (heading < 0) return [];

  const positions: DocPosition[] = [];

  for (const line of all.slice(heading + 1, heading + 40)) {
    if (/^(education|publications|presentations|abstracts|grants|funding|awards|honou?rs|teaching|service|references|patents|skills|training|memberships|peer review)\b/i.test(line.trim())) break;

    const years = [...line.matchAll(/\b((?:19|20)\d{2})\b/g)].map((match) => match[1]!);
    const current = /\b(present|current|now)\b/i.test(line);
    const parts = line.replace(DATES, "").split(/,|\s[–—-]\s/).map((part) => part.trim()).filter(Boolean);
    const orgIndex = parts.findIndex((part) => ORG.test(part));

    if (orgIndex < 0 || (years.length === 0 && !current)) continue;

    const employer = parts[orgIndex]!.replace(/^(at|in)\s+/i, "");
    const title = orgIndex > 0 ? parts.slice(0, orgIndex).join(", ") : parts[orgIndex + 1] ?? "";
    const country = resolveCountry(parts.slice(orgIndex + 1).join(", ")).country;

    positions.push({
      employer,
      title,
      start: years[0] ?? "",
      end: current ? "" : years[1] ?? years[0] ?? "",
      country: country === "USA" ? "United States" : country ?? "",
      current,
    });
  }

  return positions;
}

function readCvRules(text: string, fields: DocFields) {
  const all = lines(text);
  const head = all.slice(0, 12);
  const name = head.find(looksLikeName);
  const email = text.match(/[\w.+-]+@[\w-]+(\.[\w-]+)+/);
  const phone = text.match(/(\+?\d[\d\s().-]{8,}\d)/);

  if (name) fields.profile.full_name = stripDegrees(name);
  if (email) fields.profile.email = email[0];
  if (phone) fields.profile.phone = phone[1]!.trim();

  // Address: a line in the header starting with a street number.
  const street = head.findIndex((line) => /^\d+[a-z]?\s+[A-Za-z]/.test(line) && !/@/.test(line));

  if (street >= 0) {
    const line = head[street]!;
    const parts = line.split(",").map((part) => part.trim());

    if (parts.length >= 3) {
      fields.profile.address_line1 = parts[0]!;
      fields.profile.address_line2 = parts.slice(1).join(", ");
    } else {
      fields.profile.address_line1 = line;
      const next = head[street + 1] ?? "";

      if (/,\s*[A-Z]{2}\s+\d{5}|\d{4,6}/.test(next) && !/@/.test(next)) fields.profile.address_line2 = next;
    }
  }

  // Highest degree: "Ph.D. in Cell Biology, University of X, 2019". Doctoral
  // degrees first, then master's, then bachelor's.
  const DEGREE_LEVELS: [RegExp, (line: string) => string][] = [
    [/\b(Ph\.?\s?D\.?|Doctor of Philosophy|D\.?Phil|M\.?D\.?(?=[\s,])|Doctor of Medicine)/, (line) => (/M\.?D\.?(?=[\s,])|Medicine/.test(line) && !/Ph\.?\s?D|Philosophy/.test(line) ? "Doctor of Medicine" : "Doctor of Philosophy")],
    [/\b(M\.?\s?Sc?\.?(?=[\s,])|M\.?A\.?(?=[\s,])|Master of [A-Z][a-z]+|MPH\b|M\.?Eng\.?(?=[\s,])|MBA\b)/, (line) => line.match(/Master of [A-Z][a-z]+(?: [A-Z][a-z]+)?/)?.[0] ?? (/MPH/.test(line) ? "Master of Public Health" : /MBA/.test(line) ? "Master of Business Administration" : /M\.?A\.?(?=[\s,])/.test(line) ? "Master of Arts" : /Eng/.test(line) ? "Master of Engineering" : "Master of Science")],
    [/\b(B\.?\s?Sc?\.?(?=[\s,])|B\.?A\.?(?=[\s,])|Bachelor of [A-Z][a-z]+|B\.?Tech\.?(?=[\s,])|B\.?Pharm\.?(?=[\s,])|MBBS\b)/, (line) => line.match(/Bachelor of [A-Z][a-z]+(?: [A-Z][a-z]+)?/)?.[0] ?? (/MBBS/.test(line) ? "Bachelor of Medicine, Bachelor of Surgery" : /B\.?A\.?(?=[\s,])/.test(line) ? "Bachelor of Arts" : /Tech/.test(line) ? "Bachelor of Technology" : /Pharm/.test(line) ? "Bachelor of Pharmacy" : "Bachelor of Science")],
  ];
  let degreeLine: string | undefined;
  let degreeName = "";

  for (const [pattern, name] of DEGREE_LEVELS) {
    const candidates = all.filter((line) => pattern.test(line) && !looksLikeName(line));
    // Prefer the education entry ("… in X, University …") over other mentions.
    const line = candidates.find((value) => ORG.test(value) || /\bin\s+[A-Z]/.test(value)) ?? candidates[0];

    if (line) {
      degreeLine = line;
      degreeName = name(line);
      break;
    }
  }

  if (degreeLine) {
    fields.profile.degree = degreeName;
    const rest = degreeLine.replace(DATES, "").split(",").map((part) => part.trim()).filter(Boolean);
    const subject = degreeLine.match(/\bin\s+([A-Z][^,(]{2,60})/);
    const university = rest.find((part) => ORG.test(part));

    if (subject) fields.profile.degree_field = subject[1]!.trim();
    if (university) fields.profile.degree_university = university.replace(/^.*?\b(?=(University|Universit|[A-Z][\w]+ (University|Institute|College)))/, "").trim();

    // Country: from the rest of the education line ("…, Boston, MA, USA").
    const country = resolveCountry(degreeLine.replace(DATES, "")).country;

    if (country) fields.profile.degree_country = country === "USA" ? "United States" : country;
  }

  // Current position: the first entry under an experience heading, "Title, Employer".
  const heading = all.findIndex((line) => /^(professional |research |academic )?(experience|employment|appointments|positions)\b/i.test(line));

  if (heading >= 0) {
    const entry = all.slice(heading + 1, heading + 4).find((line) => line.includes(",") || ORG.test(line));

    if (entry) {
      const parts = entry.replace(DATES, "").split(",").map((part) => part.trim()).filter(Boolean);
      const orgIndex = parts.findIndex((part) => ORG.test(part));

      if (orgIndex > 0) {
        fields.profile.job_title = parts.slice(0, orgIndex).join(", ");
        fields.profile.employer = parts[orgIndex]!;
      } else if (orgIndex === 0 && parts.length > 1) {
        fields.profile.employer = parts[0]!;
        fields.profile.job_title = parts[1]!;
      }
    }
  }

  fields.positions = readPositionsRules(all);

  if (fields.profile.degree_field && !fields.profile.field_of_expertise) {
    fields.profile.field_of_expertise = fields.profile.degree_field.toLowerCase();
  }

  const institutions = all
    .flatMap((line) => line.match(/\b(University of [A-Z][\w]+(?: [A-Z][\w]+)*|[A-Z][\w]+(?: [A-Z][\w]+)* (University|Institute|College|Hospital|School of Medicine)(?: of [A-Z][\w]+(?: [A-Z][\w]+)*)?)\b/g) ?? [])
    .map((value) => value.trim());

  fields.institutions = unique([fields.profile.employer ?? "", fields.profile.degree_university ?? "", ...institutions]).slice(0, 20);
}

function readDecisionRules(text: string, fields: DocFields) {
  const receipt = text.match(/\b([A-Z]{3}\d{10})\b/);
  const form = text.match(/\b(I-?140|I-?485|I-?129|I-?797)\b/i);

  fields.decision.officer_id = findOfficerId(text);
  fields.decision.receipt_number = receipt?.[1] ?? "";
  fields.decision.form = form ? form[1]!.toUpperCase().replace(/^I(\d)/, "I-$1") : "";
  fields.decision.decision_date = isoDate(text);
  fields.decision.outcome = /\b(is|has been|was) denied\b|\bdenial\b/i.test(text)
    ? "denied"
    : /\b(is|has been|was) approved\b|\bapproval notice\b/i.test(text)
      ? "approved"
      : /\brequest for evidence\b/i.test(text)
        ? "rfe"
        : "";

  if (/national interest waiver|\bNIW\b|EB-?2/i.test(text)) fields.decision.form = fields.decision.form || "I-140";
}

function readLetterRules(text: string, fields: DocFields) {
  const all = lines(text);
  const sign = all.findIndex((line) => /^(sincerely|yours (truly|faithfully)|best regards|respectfully|kind regards)/i.test(line));

  if (sign >= 0) {
    const after = all.slice(sign + 1, sign + 6).filter((line) => !/^(signature|\/s\/)/i.test(line));
    const nameIndex = after.findIndex(looksLikeName);

    if (nameIndex >= 0) {
      fields.writer.name = stripDegrees(after[nameIndex]!);
      fields.writer.title = after[nameIndex + 1] ?? "";
      fields.writer.institution = after.slice(nameIndex + 1).find((line) => /universit|institut|college|hospital|center|centre|laborator|school|inc\.?|ltd/i.test(line)) ?? "";
    }
  }
}

function readEmploymentRules(text: string, fields: DocFields) {
  const title = text.match(/\b(?:position|appointment|role|title) (?:of|as)\s+(?:an? |the )?([A-Z][\w-]*(?:\s+(?:[A-Z][\w-]*|of|in|and))*)/);
  const since = text.match(new RegExp(`\\b(?:since|from|effective|start(?:ing)? date(?: of| is|:)?|employed (?:here |with us )?since)\\s+((?:${MONTHS})\\s+\\d{1,2},?\\s+\\d{4}|(?:${MONTHS})\\s+\\d{4}|\\d{1,2}\\/\\d{1,2}\\/\\d{4})`, "i"));
  const head = lines(text).slice(0, 8);
  const employer = head.find((line) => ORG.test(line) && !/@|\d{3}/.test(line));
  const subject = lines(text).find((line) => /^(re|subject)\s*:/i.test(line));

  fields.employment.job_title = title?.[1]?.trim() ?? "";
  fields.employment.start_date = since ? isoDate(since[1]!) || since[1]! : "";
  fields.employment.employer = employer ?? "";
  fields.employment.letter_title = subject ? subject.replace(/^(re|subject)\s*:\s*/i, "") : "";

  readLetterRules(text, fields);
  fields.employment.signer = fields.writer.name;
  fields.writer = { name: "", title: "", institution: "" };
}

function readReviewRules(text: string, fields: DocFields, completed: boolean) {
  const journal = text.match(/\b(?:submitted to|for|reviewing for|on behalf of)\s+(?:the\s+)?((?:Journal of|[A-Z][\w&-]*)(?:\s+(?:[A-Z][\w&:-]*|of|and|in|for|the))*)/);
  const quoted = text.match(/["“]([^"”]{12,300})["”]/);
  const titled = text.match(/\b(?:manuscript )?title\s*:\s*([^\n]{8,300})/i);
  const year = text.match(/\b(20\d{2}|19\d{2})\b/);

  fields.review.journal = journal?.[1]?.trim() ?? "";
  fields.review.manuscript_title = (titled?.[1] ?? quoted?.[1] ?? "").trim();
  fields.review.year = year?.[1] ?? "";
  fields.review.completed = completed ? "yes" : "";
}

export function readTextWithRules(text: string, expected: DocKind | null): DocReading {
  const fields = emptyFields();
  const readable = text.replace(/\s/g, "").length >= 40;

  if (!readable) {
    return {
      check: {
        expected,
        kind: "other",
        match: "unsure",
        reason: "This PDF is a scan without readable text, so Elpis couldn't check it. Please make sure it is the right document.",
        by: "rules",
        checkedAt: new Date().toISOString(),
      },
      fields,
    };
  }

  const { kind, best } = score(text);
  const expectedScore = expected ? scoreOf(text, expected) : 0;
  let match: DocCheck["match"];
  let reason: string;

  if (!expected) {
    match = kind === "other" ? "unsure" : "yes";
    reason = kind === "other" ? "" : `Looks like ${DOC_KIND_LABEL[kind]}.`;
  } else if (kind === expected || (expectedScore >= 5 && expectedScore >= best - 2)) {
    match = "yes";
    reason = `Looks like ${DOC_KIND_LABEL[expected]}.`;
  } else if (kind !== "other" && best >= 7 && best - expectedScore >= 4) {
    match = "no";
    reason = `This looks like ${DOC_KIND_LABEL[kind]}, not ${DOC_KIND_LABEL[expected]}.`;
  } else {
    match = "unsure";
    reason = `Elpis couldn't confirm this is ${DOC_KIND_LABEL[expected]}. Please check it.`;
  }

  const readAs = match === "yes" && expected ? expected : kind;
  const ids = findIdentifiers(text);

  fields.pmids = ids.pmids;
  fields.dois = ids.dois;
  fields.pmcids = ids.pmcids;

  if (readAs === "cv") readCvRules(text, fields);
  if (readAs === "uscis_decision") readDecisionRules(text, fields);
  if (readAs === "recommendation_letter") readLetterRules(text, fields);
  if (readAs === "employment_letter") readEmploymentRules(text, fields);
  if (readAs === "review_confirmation" || readAs === "review_invitation") readReviewRules(text, fields, readAs === "review_confirmation");

  return {
    check: { expected, kind: match === "yes" && expected ? expected : kind, match, reason, by: "rules", checkedAt: new Date().toISOString() },
    fields,
  };
}

// ---------------------------------------------------------------------------
// Claude
// ---------------------------------------------------------------------------

const text = (description: string) => z.string().describe(description);

const PersonSchema = z.object({ name: text("Full name without titles"), title: text("Their title or position"), institution: text("Their institution") });

const ReadingSchema = z.object({
  kind: z.enum(DOC_KINDS as [DocKind, ...DocKind[]]).describe("What this document is."),
  is_expected: z.enum(["yes", "no", "unsure"]).describe("Whether it is the kind of document expected."),
  reason: text("One short sentence for the user about what the document is."),
  profile: z
    .object({
      full_name: text("Person's name without titles or degrees, or empty."),
      address_line1: text("Street address, or empty."),
      address_line2: text("City, state/region and postal code, or empty."),
      phone: text("Phone, or empty."),
      email: text("Email, or empty."),
      field_of_expertise: text("Research field in a few words, e.g. 'cancer biology', or empty."),
      employer: text("Current employer, or empty."),
      job_title: text("Current job title, or empty."),
      degree: text("Highest degree, spelled out, e.g. 'Doctor of Philosophy', or empty."),
      degree_field: text("Field of that degree, or empty."),
      degree_university: text("University that granted it, or empty."),
      degree_country: text("Country of that university, or empty."),
    })
    .describe("CV facts. Empty strings for anything not stated, and for documents that are not a CV."),
  publications: z
    .array(
      z.object({
        title: text("Article title exactly as written"),
        journal: text("Journal, or empty"),
        year: text("Year, or empty"),
        pmid: text("PMID if written next to it (digits only), or empty"),
        doi: text("DOI if written next to it, or empty"),
      }),
    )
    .describe("EVERY journal article listed on a CV, including in-press and preprints. One entry per paper; do not stop early or sample."),
  pmids: z.array(z.string()).describe("Every PubMed ID written anywhere in the document (digits only)."),
  dois: z.array(z.string()).describe("Every DOI written anywhere in the document."),
  presentations: z
    .array(
      z.object({
        year: text("Year"),
        conference: text("Conference or meeting name"),
        venue: text("City and country, or empty"),
        abstract_title: text("Title of the abstract"),
        presentation_type: z.enum(["", "poster", "talk"]),
        award: text("Any award this presentation received, or empty"),
      }),
    )
    .describe("EVERY conference presentation or abstract listed on a CV."),
  reviews: z
    .array(z.object({ year: text("Year"), journal: text("Journal"), manuscript_title: text("Manuscript title if listed, or empty") }))
    .describe("Manuscript reviews for journals listed on a CV: one entry per review if listed individually, otherwise one per journal and year."),
  references: z.array(PersonSchema).describe("People listed in a CV's References section."),
  institutions: z.array(z.string()).describe("Every institution the person has worked, trained or studied at."),
  positions: z
    .array(
      z.object({
        employer: text("The university, institute or company, as named (e.g. 'University of Michigan')."),
        title: text("The job title, e.g. 'Postdoctoral Fellow'."),
        start: text("Start as YYYY or YYYY-MM, or empty."),
        end: text("End as YYYY or YYYY-MM; empty if current."),
        country: text("Country of the employer, or empty."),
        current: z.boolean().describe("True if this is a current position."),
      }),
    )
    .describe("For a CV: every job or research position (employment, postdoctoral and research appointments), current and past, most recent first. Not degrees or student positions. Empty otherwise."),
  writer: PersonSchema.describe("For a recommendation letter: who wrote and signed it. Empty otherwise."),
  decision: z
    .object({
      officer_id: text("Officer identifier on a USCIS decision, e.g. XM0000, or empty."),
      receipt_number: text("Receipt number, e.g. LIN2190012345, or empty."),
      decision_date: text("Decision date as YYYY-MM-DD, or empty."),
      form: text("Form, e.g. I-140, or empty."),
      outcome: z.enum(["", "approved", "denied", "rfe"]),
    })
    .describe("For a USCIS decision. Empty otherwise."),
  employment: z
    .object({
      employer: text("Employer named in the letter"),
      job_title: text("The person's job title"),
      start_date: text("Start date as YYYY-MM-DD (or YYYY-MM), or empty"),
      letter_title: text("A short title for the letter, e.g. 'Employment verification letter from <employer>'"),
      signer: text("Who signed it"),
    })
    .describe("For an employment letter. Empty otherwise."),
  review: z
    .object({
      journal: text("Journal the manuscript was submitted to"),
      year: text("Year of the invitation or review"),
      manuscript_title: text("Manuscript title, or empty if not shown"),
      completed: z.enum(["", "yes", "no"]).describe("'yes' if this confirms a completed review, 'no' if it is only an invitation"),
    })
    .describe("For a manuscript review invitation or completion confirmation. Empty otherwise."),
  presentation: z
    .object({
      conference: text("The meeting / conference name"),
      year: text("Year"),
      venue: text("City and country (or 'online'), or empty"),
      abstract_title: text("Title of the abstract, poster or talk"),
      presentation_type: z.enum(["", "poster", "talk"]),
      abstract_published: z.enum(["", "yes", "no"]).describe("'yes' if the document shows the abstract was published (e.g. in a journal supplement or proceedings)"),
      award: text("Name of any award or prize this presentation received, or empty"),
      award_quote: text("The sentence stating the award, copied word for word, or empty"),
      award_emphasis: z.array(z.string()).describe("Words inside award_quote to emphasise"),
    })
    .describe("For a conference abstract, programme page or presentation award certificate. Empty otherwise."),
});

type Reading = z.infer<typeof ReadingSchema>;

const SYSTEM = `You read one PDF uploaded to an EB-1A petition builder and report what it is and the facts it states. These facts are reused throughout the petition, so be thorough and exact.
- Read every page and every section before answering. Lists (publications, presentations, reviews, institutions, references) must be complete: include every item, never a sample.
- Copy names, titles and identifiers exactly as written.
- Read scanned pages too.
- Only report what is written in the document. Never guess or invent values: leave them empty.`;

const REQUEST_TIMEOUT_MS = 10 * 60 * 1000;

function anthropic() {
  return new Anthropic({ timeout: REQUEST_TIMEOUT_MS, maxRetries: 3 });
}

function pdfBlock(bytes: Uint8Array) {
  return { type: "document" as const, source: { type: "base64" as const, media_type: "application/pdf" as const, data: Buffer.from(bytes).toString("base64") } };
}

async function askClaude(bytes: Uint8Array, prompt: string): Promise<Reading> {
  if (bridgeEnabled()) {
    return (await askBridge("read_document", { system: SYSTEM, prompt, pdf: bytes, jsonSchema: z.toJSONSchema(ReadingSchema, { target: "draft-7" }) as Record<string, unknown> }, ReadingSchema)).data as Reading;
  }

  const response = await anthropic().beta.messages.parse({
    model: claudeModel(),
    max_tokens: 32000,
    betas: ["server-side-fallback-2026-07-01"],
    fallbacks: "default",
    output_config: { effort: "high", format: zodOutputFormat(ReadingSchema) },
    system: SYSTEM,
    messages: [{ role: "user", content: [pdfBlock(bytes), { type: "text", text: prompt }] }],
  });

  if (response.stop_reason === "refusal" || response.stop_reason === "max_tokens" || !response.parsed_output) {
    throw new Error("claude_unreadable");
  }

  return response.parsed_output;
}

const keyOf = (value: string) => value.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

/** Merge two lists, keeping the first copy of each key and filling its blanks from later copies. */
function mergeBy<T extends object>(first: T[], second: T[], key: (item: T) => string): T[] {
  const result: T[] = [];
  const index = new Map<string, number>();

  for (const item of [...first, ...second]) {
    const k = key(item);

    if (!k) continue;

    const at = index.get(k);

    if (at === undefined) {
      index.set(k, result.length);
      result.push({ ...item });
      continue;
    }

    const kept = result[at] as Record<string, unknown>;

    for (const [field, value] of Object.entries(item)) {
      if (typeof value === "string" && value.trim() && !String(kept[field] ?? "").trim()) {
        kept[field] = value;
      }
    }
  }

  return result;
}

/** A CV feeds the whole setup, so it gets a second "what did you miss" pass. */
function mergeReadings(first: Reading, second: Reading): Reading {
  const profile = { ...first.profile };

  for (const [field, value] of Object.entries(second.profile) as [keyof Reading["profile"], string][]) {
    if (!profile[field]?.trim() && value.trim()) profile[field] = value;
  }

  return {
    ...first,
    profile,
    publications: mergeBy(first.publications, second.publications, (paper) => paper.pmid.replace(/\D/g, "") || paper.doi.toLowerCase() || keyOf(paper.title)),
    pmids: [...first.pmids, ...second.pmids],
    dois: [...first.dois, ...second.dois],
    presentations: mergeBy(first.presentations, second.presentations, (item) => `${item.year} ${keyOf(item.abstract_title)}`),
    reviews: mergeBy(first.reviews, second.reviews, (item) => `${item.year} ${keyOf(item.journal)} ${keyOf(item.manuscript_title)}`),
    references: mergeBy(first.references, second.references, (person) => keyOf(person.name)),
    institutions: [...first.institutions, ...second.institutions],
    positions: mergeBy(first.positions, second.positions, (item) => `${keyOf(item.employer)} ${keyOf(item.title)} ${item.start}`),
  };
}

async function readWithClaude(bytes: Uint8Array, expected: DocKind | null): Promise<DocReading> {
  const ask = expected
    ? `This was uploaded as ${DOC_KIND_LABEL[expected]}. Is it? Then extract every fact it states.`
    : "What is this document? Then extract every fact it states.";
  let out = await askClaude(bytes, ask);

  if (out.kind === "cv") {
    try {
      const second = await askClaude(
        bytes,
        `A first reading of this CV found the facts below. Read the whole CV again, page by page, and return everything, adding anything the first reading missed or left empty (papers, presentations, reviews, references, institutions, profile facts).\n\n${JSON.stringify(out)}`,
      );
      out = mergeReadings(out, second);
    } catch {
      // Keep the first reading.
    }
  }

  const fields = emptyFields();
  const digits = (value: string) => value.replace(/\D/g, "");

  fields.profile = Object.fromEntries(Object.entries(out.profile).filter(([, value]) => value.trim()));
  fields.publications = out.publications.map((paper) => ({ ...paper, pmid: digits(paper.pmid), doi: paper.doi.toLowerCase().trim() }));
  fields.pmids = unique([...out.pmids.map(digits), ...fields.publications.map((paper) => paper.pmid)]).filter((pmid) => /^\d{5,9}$/.test(pmid));
  fields.dois = unique([...out.dois, ...fields.publications.map((paper) => paper.doi)].map((doi) => doi.toLowerCase()));
  fields.presentations = out.presentations;
  fields.reviews = out.reviews;
  fields.references = out.references.filter((person) => person.name.trim());
  fields.institutions = unique(out.institutions);
  fields.positions = out.positions.filter((position) => position.employer.trim());
  fields.writer = out.writer;
  fields.decision = out.decision;
  fields.employment = out.employment;
  fields.review = out.review;
  fields.presentation = out.presentation;

  if (out.kind === "employment_letter") {
    if (!fields.profile.employer && out.employment.employer.trim()) fields.profile.employer = out.employment.employer.trim();
    if (!fields.profile.job_title && out.employment.job_title.trim()) fields.profile.job_title = out.employment.job_title.trim();
  }

  return {
    check: {
      expected,
      kind: out.kind,
      match: expected ? out.is_expected : out.kind === "other" ? "unsure" : "yes",
      reason: out.reason,
      by: "claude",
      checkedAt: new Date().toISOString(),
    },
    fields,
  };
}

export async function readDocument(bytes: Uint8Array, expected: DocKind | null): Promise<DocReading> {
  let text = "";

  try {
    text = await extractPdfText(bytes);
  } catch {
    text = "";
  }

  const rules = readTextWithRules(text, expected);

  if (!claudeReadingEnabled()) {
    return rules;
  }

  try {
    const claude = await readWithClaude(bytes, expected);
    // Identifiers written in the text layer are exact; keep any Claude missed.
    claude.fields.pmids = unique([...claude.fields.pmids, ...rules.fields.pmids]);
    claude.fields.dois = unique([...claude.fields.dois, ...rules.fields.dois]);
    claude.fields.pmcids = rules.fields.pmcids;

    return claude;
  } catch (error) {
    console.error("[documents] Claude could not read the PDF; using the basic reader:", error instanceof Error ? error.message : error);

    return rules;
  }
}
