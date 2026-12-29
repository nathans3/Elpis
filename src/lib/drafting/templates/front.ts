import type { DraftBlock, TextRun } from "@/lib/types";
import type { ApplicantRecord } from "@/lib/records/profile";
import { formatLetterDate } from "@/lib/records/profile";
import { numberWord } from "@/lib/records/claims";
import { exhibit, t } from "../runs";

/**
 * Cover letter, conclusion and acknowledgements. Wording follows the
 * reference petition; facts come from the shared record and the claimed
 * criteria. Missing facts render as "[needs input]" (and block export).
 */

export const NEEDS_INPUT = "[needs input]";

function fact(value: string): string {
  return value.trim() || NEEDS_INPUT;
}

function cite(id: string): TextRun[] {
  return id ? [t(" ["), exhibit([id]), t("]")] : [t(` ${NEEDS_INPUT}`)];
}

export interface CoverLetterInput {
  record: ApplicantRecord;
  /** Cover bullets of the claimed regulatory criteria, in petition order. */
  regulatoryBullets: string[];
  /** Cover bullets of the included final-merits sections. */
  finalMeritsBullets: string[];
  includesContinuedWork: boolean;
  includesBenefit: boolean;
}

export interface CoverLetter {
  letterhead: string[];
  addressee: string[];
  reference: { label: string; value: string }[];
  salutation: string;
  body: DraftBlock[];
}

export function buildCoverLetter(input: CoverLetterInput): CoverLetter {
  const { record } = input;
  const letterhead = [
    fact(record.fullName),
    fact(record.addressLine1),
    fact(record.addressLine2),
    ...(record.phone ? [`Phone: ${record.phone}`] : []),
    ...(record.email ? [`e-mail: ${record.email}`] : []),
    fact(formatLetterDate(record.letterDate)),
  ];
  const addressee = record.uscisAddress
    ? record.uscisAddress
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter(Boolean)
    : [NEEDS_INPUT];

  const body: DraftBlock[] = [
    {
      kind: "paragraph",
      runs: [
        t(
          `Thank you for your time to evaluate my I-140 petition. I am currently employed at ${fact(
            record.employer,
          )} as a ${fact(record.jobTitle)}`,
        ),
        ...cite(record.employmentLetterId),
        t(
          `. I received my ${fact(record.degree)} (${fact(record.degreeField)}) from ${fact(
            record.degreeUniversity,
          )}, ${fact(record.degreeCountry)}`,
        ),
        ...cite(record.degreeCertificateId),
        t(". Herewith I am enclosing my C.V. for your reference"),
        ...cite(record.cvId),
        t("."),
      ],
    },
  ];

  if (input.includesContinuedWork) {
    body.push({
      kind: "paragraph",
      runs: [
        t(
          "First, I have provided documentation to establish that I will continue to work in my claimed area of expertise.",
        ),
      ],
    });
  }

  const regulatory = input.regulatoryBullets.length;

  if (regulatory > 0) {
    body.push({
      kind: "paragraph",
      runs: [
        t(
          regulatory === 1
            ? `${input.includesContinuedWork ? "Next" : "First"}, I have addressed how I meet the following regulatory criterion for the EB-1A category:`
            : `${input.includesContinuedWork ? "Next" : "First"}, I have addressed how I meet the following ${numberWord(
                regulatory,
              )} regulatory criteria for the EB-1A category:`,
        ),
      ],
    });
    body.push({ kind: "bullets", items: input.regulatoryBullets.map((bullet) => [t(bullet)]) });

    // The legal frame: step one needs three criteria; step two weighs it all.
    if (regulatory >= 3) {
      body.push({
        kind: "paragraph",
        runs: [
          t(
            "Under 8 C.F.R. § 204.5(h)(3), a petitioner who has not received a major, internationally recognized award must meet at least three of the ten regulatory criteria. Meeting these criteria is the first step of the review; in the second step, the final merits determination, all of the evidence is considered together.",
          ),
        ],
      });
    }
  }

  const merits = input.finalMeritsBullets.length;

  if (merits > 0) {
    body.push({
      kind: "paragraph",
      runs: [
        t(
          merits === 1
            ? "Next, I have elaborated on how I meet the criterion listed below:"
            : `Next, I have elaborated on how I meet the ${numberWord(merits)} criteria listed below:`,
        ),
      ],
    });
    body.push({ kind: "bullets", items: input.finalMeritsBullets.map((bullet) => [t(bullet)]) });
  }

  if (input.includesBenefit) {
    body.push({
      kind: "paragraph",
      runs: [
        t(
          "Finally, I have summarized how my future stay in the United States will substantially benefit this country.",
        ),
      ],
    });
  }

  return {
    letterhead,
    addressee,
    reference: [
      { label: "RE", value: "Permanent Residency Petition for Alien of Extraordinary Ability" },
      { label: "Petitioner/Beneficiary", value: fact(record.fullName) },
      {
        label: "Classification Sought",
        value: "INA §203(b)(1)(A) Alien of Extraordinary Ability",
      },
      { label: "Type of Petition", value: "I-140 (Original Submission)" },
    ],
    salutation: "Dear Officer,",
    body,
  };
}

export interface ConclusionInput {
  record: ApplicantRecord;
  /** Cover bullets of the claimed regulatory criteria (same as the cover letter). */
  regulatoryBullets: string[];
  includesSustainedAcclaim: boolean;
  hasManuscriptReviews: boolean;
}

export function buildConclusion(input: ConclusionInput): DraftBlock[] {
  const count = input.regulatoryBullets.length;
  const blocks: DraftBlock[] = [];

  if (count > 0) {
    blocks.push({
      kind: "paragraph",
      runs: [
        t(
          count === 1
            ? "Based on the submitted evidence, I believe I meet the following regulatory criterion of 8 CFR §204.5(h)(3):"
            : `Based on the submitted evidence, I believe I meet the following ${numberWord(
                count,
              )} regulatory criteria of 8 CFR §204.5(h)(3):`,
        ),
      ],
    });
    blocks.push({ kind: "bullets", items: input.regulatoryBullets.map((bullet) => [t(bullet)]) });
  }

  const parts = [
    `I am an extraordinary researcher who seeks to remain in the United States to continue work in the field of ${fact(
      input.record.field,
    )}.`,
  ];

  if (input.includesSustainedAcclaim) {
    parts.push(
      "My extraordinary ability has been demonstrated by sustained international acclaim and my achievements have been widely recognized in the field.",
    );
  }

  parts.push(
    `My impressive background, strong record of past achievements, ${
      input.hasManuscriptReviews
        ? "recognition of expertise by journals seeking my services to review manuscripts, "
        : ""
    }and unique knowledge relevant to my current and future work indicate that I not only qualify as an alien of extraordinary ability, but also that my entry will substantially benefit prospectively the United States. Based on the foregoing, I respectfully request that my immigration visa petition be favorably processed.`,
  );

  blocks.push({ kind: "paragraph", runs: [t(parts.join(" "))] });

  return blocks;
}

export function buildAcknowledgements(record: ApplicantRecord): DraftBlock[] {
  const sentences: string[] = [];
  const field = fact(record.field);

  const letters = record.recommendationLetterIds;
  const opening = record.hasRecommendationLetters || letters.length > 0
    ? `I express my sincere gratitude to the experts in ${field} who kindly provided recommendation letters in support of this petition`
    : "";
  const collaborators = "my research collaborators who offered me the thrilling opportunity to contribute to a cutting-edge research field.";
  const officers = record.priorOfficerIds;

  if (record.priorDecisionId || record.priorDecisionIds.length > 0) {
    const who =
      officers.length > 1
        ? `immigration officers ${officers.slice(0, -1).join(", ")} and ${officers[officers.length - 1]}`
        : officers.length === 1
          ? `immigration officer ${officers[0]}`
          : "immigration officer";
    const plural = officers.length > 1 || record.priorDecisionIds.length > 1;

    sentences.push(
      `I am grateful to the ${who} who carefully reviewed my previous ${plural ? "applications" : "application"} and offered constructive feedback on my petition, greatly assisting me in refining the current submission.`,
      "As a scientist, I understand the value of constructive criticism in advancing our work and driving progress. From this perspective, I acknowledge USCIS for its commitment to ensuring the accuracy of the immigration process.",
    );
  } else {
    sentences.push(
      "I acknowledge USCIS for its commitment to ensuring the accuracy of the immigration process.",
    );
  }

  sentences.push(
    "Lastly, I extend my appreciation to you for dedicating your time and effort to evaluate the merit of my application.",
  );

  // The letters are cited (and so numbered as exhibits) where they are thanked.
  const first: TextRun[] = opening
    ? [t(opening), ...(letters.length > 0 ? [t(" ["), exhibit(letters), t("]")] : []), t(`, as well as ${collaborators}`)]
    : [t(`I express my sincere gratitude to ${collaborators}`)];

  return [{ kind: "paragraph", runs: [...first, t(` ${sentences.join(" ")}`)] }];
}

/** "Dr. Jane Doe’s Immigration Petition (EB-1A)" — the running footer. */
export function footerLabel(fullName: string): string {
  const name = fullName.trim() || "Petitioner";

  return `${name}’s Immigration Petition (EB-1A)`;
}
