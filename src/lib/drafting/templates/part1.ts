import type { DraftBlock, DraftWarning, EvidenceRow, FigureImage, TextRun } from "@/lib/types";
import type { DraftInput } from "../context";
import { exhibit, quoteRuns, t } from "../runs";
import { NEEDS_INPUT_TEXT, publicationBlocks } from "../publications";
import { normalizeJournalName } from "@/lib/research/journals";
import { publicationIndex, sortRows, type PublicationRef } from "@/lib/pipeline/views";
import { normalizeText, oxfordList } from "@/lib/pipeline/text";
import { parseEmphasis } from "@/lib/quotes/match";
import { verificationKey } from "@/lib/quotes/fields";
import { REGULATION_CLAUSES, getStandardQuote, standardEvidenceIds } from "@/lib/references/standard";

/**
 * Part 1 section templates (II judging, III authorship, IV.A originality),
 * following the reference petition's wording. Every fact comes from the
 * shared record; every quotation is a verified registry entry. Anything
 * missing renders as "[needs input]" and adds a needs_input warning.
 */

// --- shared helpers -------------------------------------------------------------

/** An uploaded logo shown beside a paragraph (as in the reference letter). */
export function logoImage(storagePath: string | undefined): FigureImage | undefined {
  const path = storagePath?.trim();

  return path ? { storagePath: path, rowId: "" } : undefined;
}

export function journalLogo(input: DraftInput, journal: string): FigureImage | undefined {
  const key = normalizeJournalName(journal);

  return logoImage((input.rowsByTable.journal_profiles ?? []).find((row) => row.values.journal_key === key)?.values.logo);
}

export function uscisLogo(input: DraftInput): FigureImage | undefined {
  return logoImage(input.profile.record?.uscisLogo);
}

export function rows(input: DraftInput, tableKey: string): EvidenceRow[] {
  return sortRows(input.rowsByTable[tableKey] ?? []);
}

export function warn(input: DraftInput, message: string, needsInput = true): void {
  input.warnings?.push({ level: "caution", message, ...(needsInput ? { code: "needs_input" } : {}) });
}

/**
 * An average printed next to a larger value of mine ("55 vs 54.96"): use as
 * few decimals as possible (at least `digits`) while the printed average
 * still reads lower than mine, so rounding never contradicts the claim.
 */
export function averageBelow(average: number, mine: number, digits = 1): string {
  for (let d = digits; d <= 6; d += 1) {
    const printed = average.toFixed(d);

    if (Number(printed) < mine) {
      return printed;
    }
  }

  return average.toFixed(6);
}

/** "Dr. Avery Lindqvist, Ph.D." -> "Avery Lindqvist". */
export function plainName(name: string): string {
  return name
    .replace(/^\s*(dr|prof|professor)\.?\s+/i, "")
    .replace(/,?\s*(ph\.?\s?d\.?|m\.?d\.?)\s*$/i, "")
    .trim();
}

export function plural(count: number, singular: string, pluralForm = `${singular}s`): string {
  return `${count} ${count === 1 ? singular : pluralForm}`;
}

export function cite(ids: string[]): TextRun[] {
  return ids.length > 0 ? [t(" ["), exhibit(ids), t("]")] : [t(` ${NEEDS_INPUT_TEXT}`)];
}

/** A quote usable in the petition: verified (or scanned, checked by eye). */
export function usable(status: string | undefined): boolean {
  return status === "verified" || status === "unreadable";
}

export interface RegistryQuote {
  text: string;
  emphasis: string[];
  sourceId: string;
}

/** Usable registry quotes about a subject (e.g. journal key) of a kind. */
export function registryQuotes(
  input: DraftInput,
  subjectType: string,
  subjectKey: string,
  kind: string,
): RegistryQuote[] {
  return rows(input, "quotes")
    .filter(
      (row) =>
        row.values.subject_type === subjectType &&
        row.values.subject_key === subjectKey &&
        row.values.kind === kind &&
        usable(row.values.verification) &&
        (row.values.source_evidence ?? "") !== "",
    )
    .map((row) => ({
      text: row.values.quote!.trim(),
      emphasis: parseEmphasis(row.values.emphasis),
      sourceId: row.values.source_evidence!,
    }));
}

export function journalPubs(index: Map<string, PublicationRef>, journalKey: string): PublicationRef[] {
  return [...index.values()].filter((pub) => normalizeJournalName(pub.journal) === journalKey);
}

export function pubPhrase(count: number): string {
  return count === 1 ? "a paper" : `${count} papers`;
}

export function possessive(name: string): string {
  return /s$/i.test(name) ? `${name}’` : `${name}’s`;
}

// --- Prior USCIS findings (II.C, III.C, IV.A3) -----------------------------------

interface Finding {
  quote: string;
  emphasis: string[];
  kind: string;
  /** The decision PDF the quote is from ("" = the first decision on file). */
  decisionId: string;
  /** The criterion as the officer headed it. */
  heading: string;
}

function findings(input: DraftInput, criterion: string, kinds: string[]): Finding[] {
  return rows(input, "prior_findings")
    .filter(
      (row) =>
        row.values.criterion === criterion &&
        kinds.includes(row.values.kind ?? "") &&
        (row.values.quote ?? "").trim() !== "",
    )
    .filter((row) => {
      if (usable(row.values[verificationKey("quote")])) {
        return true;
      }

      warn(input, "A quotation from your previous USCIS decision was not found in the decision PDF, so it is left out. Check it word for word.");

      return false;
    })
    .map((row) => ({
      quote: row.values.quote!.trim(),
      emphasis: parseEmphasis(row.values.emphasis),
      kind: row.values.kind!,
      decisionId: (row.values.decision_evidence ?? "").trim(),
      heading: (row.values.officer_heading ?? "").trim(),
    }));
}

/** Cite the decision a finding was read from (else the first decision on file). */
export function decisionCite(input: DraftInput, decisionId = ""): TextRun[] {
  const id = decisionId || input.profile.record?.priorDecisionId || "";

  if (!id) {
    warn(input, "Attach your previous USCIS decision in Your record.");
  }

  return cite(id ? [id] : []);
}

export function officerName(input: DraftInput): string {
  const id = input.profile.record?.priorOfficerId?.trim();

  return id ? `Officer ${id}` : "The officer";
}

/** "(II.C) USCIS has previously concluded that I met the criterion ..." */
export function priorFindingBlocks(input: DraftInput, criterion: string, citation: string): DraftBlock[] {
  const finding = findings(input, criterion, ["meets_criterion"])[0];

  if (!finding) {
    return [];
  }

  return [
    {
      kind: "heading",
      level: 3,
      text: `USCIS has previously concluded that I met the criterion in accordance with ${citation}`,
    },
    {
      kind: "paragraph",
      runs: [
        t(`Finally, ${officerName(input)}, who evaluated my previous I-140 petition concluded, `),
        ...quoteRuns(finding.quote, finding.emphasis),
        ...decisionCite(input, finding.decisionId),
        t("."),
      ],
      aside: uscisLogo(input),
    },
  ];
}

// --- II. Judging ----------------------------------------------------------------------

export function reviewBlocks(input: DraftInput): DraftBlock[] {
  const reviews = rows(input, "manuscript_reviews");

  if (reviews.length === 0) {
    return [];
  }

  const journals = new Set(reviews.map((row) => normalizeJournalName(row.values.journal ?? ""))).size;
  const counts = `${plural(reviews.length, "manuscript")} submitted to ${plural(journals, "journal")}`;
  // The completion confirmation is required for every review (the invitation is optional).
  const unconfirmed = reviews.filter((row) => !(row.values.completion_pdf ?? "").trim() && row.evidenceItemIds.length === 0);

  if (unconfirmed.length > 0) {
    warn(
      input,
      `Attach the journal's review completion email (PDF) for ${plural(unconfirmed.length, "manuscript review")}: ${unconfirmed
        .map((row) => `${row.values.journal ?? "?"} ${row.values.year ?? ""}`.trim())
        .join("; ")}.`,
    );
  }

  /** Completion first, then the invitation, then anything else attached. */
  const reviewEvidence = (row: (typeof reviews)[number]) =>
    [...new Set([row.values.completion_pdf, row.values.invitation_pdf, ...row.evidenceItemIds].filter((id): id is string => Boolean(id?.trim())))];

  return [
    { kind: "heading", level: 3, text: "Evidences of my participation as a reviewer of manuscripts" },
    {
      kind: "table",
      table: {
        id: "reviews",
        caption: "Summary of my participation as a reviewer of manuscripts",
        headers: ["No", "Year", "Journal", "Title of the manuscript", "Evidence"],
        rows: reviews.map((row, index) => [
          [t(`${index + 1}`)],
          [t(row.values.year ?? "")],
          [t(row.values.journal ?? "")],
          [t(row.values.manuscript_title?.trim() || "Confidential manuscript")],
          [exhibit(reviewEvidence(row))],
        ]),
      },
    },
    {
      kind: "paragraph",
      runs: [
        t(`I reviewed ${counts} [`),
        { text: "", tableRef: "reviews" },
        t(
          "]. Letters and/or e-mails from the journal publishing group indicate that I completed the task of reviewing the manuscripts listed in ",
        ),
        { text: "", tableRef: "reviews" },
        t(". Therefore, I satisfy the clause, "),
        ...quoteRuns(REGULATION_CLAUSES.judging, ["judge of the work of others"]),
        t(". Since I reviewed the manuscripts independently, I satisfy the clause, "),
        ...quoteRuns(REGULATION_CLAUSES.judgingIndividually, ["individually"]),
        t("."),
      ],
    },
    { kind: "pullquote", runs: [t(`“I reviewed ${counts}”`)] },
  ];
}

export function editorialBoardBlocks(input: DraftInput): DraftBlock[] {
  const boards = rows(input, "editorial_boards").filter((row) => (row.values.journal ?? "").trim());

  if (boards.length === 0) {
    return [];
  }

  const blocks: DraftBlock[] = [
    {
      kind: "heading",
      level: 3,
      text: "Evidences of my participation on the Editorial Boards of scientific journals",
    },
  ];

  boards.forEach((row, index) => {
    const journal = row.values.journal!.trim();
    const about = registryQuotes(input, "journal", normalizeJournalName(journal), "about")[0];

    if (row.evidenceItemIds.length === 0) {
      warn(input, `Attach the appointment letter for the ${journal} editorial board.`);
    }

    if (!about) {
      warn(input, `No description of ${journal} yet: press Run this section so Elpis finds its About page (or add one yourself under “How each journal describes itself”).`);
    }

    blocks.push({ kind: "heading", level: 4, numbered: false, text: `Example ${index + 1}: ${journal}` });
    blocks.push({
      kind: "paragraph",
      runs: [
        t(`I serve on the ${row.values.role?.trim() || NEEDS_INPUT_TEXT} of the peer-reviewed international journal, ${journal}`),
        ...cite(row.evidenceItemIds),
        ...(about ? [t(", which is "), ...quoteRuns(about.text, about.emphasis), t(" ["), exhibit([about.sourceId]), t("]")] : []),
        t("."),
      ],
      aside: journalLogo(input, journal),
    });
  });

  const journals = boards.map((row) => row.values.journal!.trim());
  blocks.push({
    kind: "paragraph",
    runs: [
      t(
        `As a member of the editorial ${journals.length === 1 ? "board" : "boards"} of ${oxfordList(journals)}, I evaluate manuscripts submitted by other researchers and help decide which of them the journal publishes. Therefore, I satisfy the clause, `,
      ),
      ...quoteRuns(REGULATION_CLAUSES.judging, []),
      t("."),
    ],
  });

  return blocks;
}

/** Plain-language versions used until the Policy Manual PDF is attached. */
export const POLICY_PARAPHRASE: Record<string, string> = {
  criterion4:
    "Under the USCIS Policy Manual, peer reviewing for a scholarly journal, shown by the journal’s request and proof that the review was completed, is an example of judging the work of others in the same or an allied field.",
  criterion6:
    "Under the USCIS Policy Manual, a scholarly article reports on original research, is written by a researcher or expert in the field, and is generally peer reviewed by other experts in that field.",
  final_merits:
    "In this second step, the USCIS Policy Manual directs the officer to consider the petition in its entirety and to decide, by a preponderance of the evidence, whether the person has sustained national or international acclaim and is among that small percentage at the very top of the field.",
};

/**
 * "The USCIS Policy Manual explains, “…” [Exhibit N]." from a shipped standard
 * quote; a paraphrase without quotation marks until the chapter is attached.
 */
export function policyManualRuns(input: DraftInput, lead: string, quoteId: string): TextRun[] {
  const quote = getStandardQuote("uscis_pm_framework", quoteId)!;
  const ids = standardEvidenceIds(input.evidence, "uscis_pm_framework");

  if (ids.length === 0) {
    input.warnings?.push({
      level: "info",
      message: "Attach the USCIS Policy Manual chapter (Volume 6, Part F, Chapter 2) in Your record → Reference library to quote the standard word for word.",
    });

    return [t(POLICY_PARAPHRASE[quoteId] ?? "")];
  }

  return [t(lead), ...quoteRuns(quote.text, quote.emphasis), ...cite(ids.slice(0, 1)), t(".")];
}

export function judgingBlocks(input: DraftInput): DraftBlock[] {
  const evidence = [...reviewBlocks(input), ...editorialBoardBlocks(input)];
  const prior = priorFindingBlocks(input, "judging", "8 CFR §204.5(h)(3)(iv)");

  if (evidence.length === 0) {
    return prior;
  }

  return [
    { kind: "paragraph", runs: policyManualRuns(input, "The USCIS Policy Manual explains how this criterion is met: ", "criterion4") },
    ...evidence,
    ...prior,
  ];
}

// --- III. Authorship -------------------------------------------------------------------

export function authoredArticleBlocks(input: DraftInput): DraftBlock[] {
  const blocks = publicationBlocks(input, {
    caption: "List of journals where I published my original research findings",
    withJournals: true,
    tableId: "publications",
  });
  const count = publicationIndex(input.rowsByTable.publications ?? []).size;

  if (count > 0) {
    blocks.push({
      kind: "pullquote",
      runs: [t(`“I authored ${plural(count, "original research article")} in peer-reviewed, scientific journals”`)],
    });
  }

  return blocks;
}

function presentationKind(row: EvidenceRow): string {
  const type = row.values.presentation_type;

  return type === "poster" ? "poster" : type === "talk" ? "talk" : "";
}

/** The award's verified quotation runs (with exhibit), or [] when none is usable. */
function awardQuoteRuns(input: DraftInput, row: EvidenceRow): TextRun[] {
  const quote = row.values.award_quote?.trim();

  if (!quote) {
    return [];
  }

  if (!usable(row.values[verificationKey("award_quote")])) {
    warn(input, `The award quotation for \u201c${row.values.abstract_title ?? ""}\u201d was not found in its PDF, so it is left out.`);

    return [];
  }

  return [t(" "), ...quoteRuns(quote, parseEmphasis(row.values.award_emphasis)), ...cite(row.evidenceItemIds)];
}

/** Varied lead-ins for journal-policy quotations, so five examples do not read alike. */
export function policyLeadIn(position: number, journal: string): string {
  const leads = [
    "Editorial policy of the journal states, ",
    `${journal} describes its editorial standard as follows: `,
    "The journal’s aims and scope state, ",
    `${journal}’s editorial policy reads, `,
    "The journal’s guidelines for authors state, ",
  ];

  return leads[position % leads.length]!;
}

/** "Best Poster Award" -> "the Best Poster Award"; keeps "a travel grant", "my …". */
export function withArticle(name: string): string {
  return /^(the|a|an|my|our|one|two|three|first|second|third)\b/i.test(name) ? name : `the ${name}`;
}

/** ", for which I received X “…” [Exhibit N]" (single-presentation form). */
function awardRuns(input: DraftInput, row: EvidenceRow): TextRun[] {
  const award = row.values.award?.trim();

  return award ? [t(`, for which I received ${withArticle(award)}`), ...awardQuoteRuns(input, row)] : [];
}

export function presentationBlocks(input: DraftInput): DraftBlock[] {
  const presentations = rows(input, "presentations");

  if (presentations.length === 0) {
    return [];
  }

  // A poster or talk is a scholarly article only when its abstract was
  // published; otherwise it supports the record without claiming the clause.
  const published = presentations.filter((row) => row.values.abstract_published === "yes").length;
  const closing: TextRun[] =
    published > 0
      ? [
          t(
            presentations.length === 1
              ? "The abstract of this presentation was published, so it is a scholarly article in the field. Therefore, I satisfy the clause, "
              : published === presentations.length
                ? "The abstracts of these presentations were published, so they are scholarly articles in the field. Therefore, I satisfy the clause, "
                : `The abstracts of ${published} of these presentations were published, so they are scholarly articles in the field. Therefore, I satisfy the clause, `,
          ),
          ...quoteRuns(REGULATION_CLAUSES.authorship, []),
          t("."),
        ]
      : [
          t(
            "Being selected to present my findings to experts at international scientific meetings further shows that my scholarly work is recognized by others in my field.",
          ),
        ];

  if (presentations.length === 1) {
    const row = presentations[0]!;
    const kind = presentationKind(row);
    const venue = row.values.venue?.trim();

    if (row.evidenceItemIds.length === 0) {
      warn(input, "Attach the abstract-book page (or program) that shows your presentation.");
    }

    return [
      {
        kind: "heading",
        level: 3,
        text: `Evidence of my ${kind === "talk" ? "talk" : kind === "poster" ? "poster presentation" : "presentation"} in scientific congress`,
      },
      {
        kind: "paragraph",
        runs: [
          t(
            `I presented ${kind ? `a ${kind}` : "my work"} entitled, “${row.values.abstract_title?.trim() ?? ""}” at the ${row.values.year ?? ""} ${row.values.conference?.trim() ?? ""}${venue ? ` held at ${venue}` : ""}`,
          ),
          ...cite(row.evidenceItemIds),
          ...awardRuns(input, row),
          t("."),
        ],
      },
      { kind: "paragraph", runs: closing },
    ];
  }

  const posters = presentations.filter((row) => presentationKind(row) === "poster").length;
  const talks = presentations.filter((row) => presentationKind(row) === "talk").length;
  const presented =
    posters + talks === presentations.length && posters > 0 && talks > 0
      ? `${plural(posters, "poster", "posters")} and ${plural(talks, "talk", "talks")}`
      : posters === presentations.length
        ? plural(posters, "poster", "posters")
        : talks === presentations.length
          ? plural(talks, "talk", "talks")
          : plural(presentations.length, "presentation", "presentations");
  const congresses = new Set(presentations.map((row) => normalizeText(row.values.conference ?? ""))).size;
  const blocks: DraftBlock[] = [
    { kind: "heading", level: 3, text: "Evidence of my presentations in scientific congresses" },
    {
      kind: "table",
      table: {
        id: "presentations",
        caption: "List of my presentations in scientific congresses",
        headers: ["No.", "Year", "Conference", "Venue", "Title of poster or talk", "Evidence"],
        rows: presentations.map((row, index) => [
          [t(`${index + 1}`)],
          [t(row.values.year ?? "")],
          [t(row.values.conference ?? "")],
          [t(row.values.venue?.trim() || "—")],
          [t(row.values.abstract_title ?? "")],
          [exhibit(row.evidenceItemIds)],
        ]),
      },
    },
    {
      kind: "paragraph",
      runs: [
        t(`I presented ${presented} at ${plural(congresses, "scientific congress", "scientific congresses")} [`),
        { text: "", tableRef: "presentations" },
        t("]."),
      ],
    },
  ];

  for (const row of presentations) {
    const award = row.values.award?.trim();

    if (award) {
      blocks.push({
        kind: "paragraph",
        runs: [
          t(
            `I received ${withArticle(award)} for my ${presentationKind(row) || "presentation"} entitled, \u201c${row.values.abstract_title?.trim() ?? ""}\u201d at the ${row.values.year ?? ""} ${row.values.conference?.trim() ?? ""}`,
          ),
          ...awardQuoteRuns(input, row),
          t("."),
        ],
      });
    }
  }

  blocks.push({ kind: "paragraph", runs: closing });

  return blocks;
}

export function authorshipBlocks(input: DraftInput): DraftBlock[] {
  const articles = authoredArticleBlocks(input);
  const rest = [...presentationBlocks(input), ...priorFindingBlocks(input, "authorship", "8 CFR §204.5(h)(3)(vi)")];

  if (articles.length === 0) {
    return rest;
  }

  return [
    {
      kind: "paragraph",
      runs: policyManualRuns(input, "The USCIS Policy Manual describes the scholarly articles this criterion requires: ", "criterion6"),
    },
    ...articles,
    ...rest,
  ];
}

// --- IV.A Originality --------------------------------------------------------------------

export function mediaNoveltyBlocks(input: DraftInput): DraftBlock[] {
  const index = publicationIndex(input.rowsByTable.publications ?? []);
  const items = rows(input, "media_coverage").filter((row) => {
    const quote = row.values.novelty_quote?.trim();

    if (!quote || !index.has(row.values.pub_row_id ?? "")) {
      return false;
    }

    if (!usable(row.values[verificationKey("novelty_quote")])) {
      warn(input, `The novelty quotation from ${row.values.outlet ?? "a news outlet"} was not found in its PDF, so it is left out.`);

      return false;
    }

    return true;
  });

  if (items.length === 0) {
    return [];
  }

  const blocks: DraftBlock[] = [
    {
      kind: "heading",
      level: 3,
      text: "News media covering my research findings specifically highlighted the novelty of my research findings",
    },
  ];

  items.forEach((row, position) => {
    const pub = index.get(row.values.pub_row_id!)!;

    if (row.evidenceItemIds.length === 0) {
      warn(input, `Attach the ${row.values.outlet ?? "news"} article PDF.`);
    }

    if (items.length > 1) {
      blocks.push({ kind: "heading", level: 4, numbered: false, text: `Example ${position + 1}: ${row.values.outlet}` });
    }

    blocks.push({
      kind: "paragraph",
      runs: [
        t(`I published a paper in ${pub.journal}`),
        ...cite(pub.evidenceItemIds),
        t(`. ${row.values.outlet}, a news outlet that covered this publication, acclaimed, `),
        ...quoteRuns(row.values.novelty_quote!.trim(), parseEmphasis(row.values.novelty_emphasis)),
        ...cite(row.evidenceItemIds),
        t("."),
      ],
      aside: logoImage(row.values.outlet_logo),
    });
  });

  blocks.push({
    kind: "paragraph",
    runs: [
      t(
        items.length === 1
          ? "Since the news outlet covering my publication explicitly recognized the novelty of my research finding, I respectfully request that it be considered as evidence of my original scientific contribution."
          : "Since the news outlets covering my publications explicitly recognized the novelty of my research findings, I respectfully request that they be considered as evidence of my original scientific contribution.",
      ),
    ],
  });

  return blocks;
}

export const MAX_ORIGINALITY_EXAMPLES = 5;

/** Reference-style conclusions, rotated so the examples do not repeat. */
function originalityConclusion(position: number, journal: string, papers: number): string {
  const phrase = pubPhrase(papers);
  const publications = papers === 1 ? "publication" : "publications";
  const stand = papers === 1 ? "stands" : "stand";
  const serve = papers === 1 ? "serves" : "serve";

  switch (position % 5) {
    case 0:
      return `Since ${journal} prioritizes originality in its publications, given that I have published my findings in this journal, my contributions stand as evidence of my original scientific work.`;
    case 1:
      return `Given that ${journal} mandates originality as a criterion for publication acceptance, and considering I have successfully published ${phrase} in ${journal}, my ${publications} therein ${stand} as clear evidence of my original research contribution.`;
    case 2:
      return `Given that ${journal} embraces articles featuring original research, and as I have successfully published ${phrase} in ${journal}, my ${publications} therein ${serve} as tangible evidence of my original research contribution.`;
    case 3:
      return `Considering ${possessive(journal)} emphasis on originality in its article selection process, coupled with my successful publication in the journal, my work stands as additional testament to my original research contribution.`;
    default:
      return `Since ${journal} is dedicated to publishing original scientific research, and having successfully published ${phrase} in ${journal}, my work in this journal serves as concrete evidence of my original research contribution.`;
  }
}

export function journalOriginalityBlocks(input: DraftInput): DraftBlock[] {
  const index = publicationIndex(input.rowsByTable.publications ?? []);
  const journals = new Map<string, { name: string; pubs: PublicationRef[] }>();

  for (const pub of index.values()) {
    const key = normalizeJournalName(pub.journal);

    if (!key) {
      continue;
    }

    const entry = journals.get(key) ?? { name: pub.journal, pubs: [] };
    entry.pubs.push(pub);
    journals.set(key, entry);
  }

  // Journals with a verified originality quote; most-published first.
  const examples = [...journals.entries()]
    .map(([key, entry]) => ({ key, ...entry, quote: registryQuotes(input, "journal", key, "originality")[0] }))
    .filter((entry) => entry.quote)
    .sort((a, b) => b.pubs.length - a.pubs.length)
    .slice(0, MAX_ORIGINALITY_EXAMPLES);

  if (examples.length === 0) {
    if (journals.size > 0) {
      warn(
        input,
        "No journal's About page has been quoted yet: press Run this section so Elpis finds each journal's “original work” policy (or add one yourself below).",
      );
    }

    return [];
  }

  if (examples.length < Math.min(MAX_ORIGINALITY_EXAMPLES, journals.size)) {
    warn(
      input,
      `Only ${plural(examples.length, "journal")} ${examples.length === 1 ? "has" : "have"} a verified originality quotation; up to ${MAX_ORIGINALITY_EXAMPLES} examples can be shown.`,
      false,
    );
  }

  const blocks: DraftBlock[] = [
    {
      kind: "heading",
      level: 3,
      text: "The journals where I published my findings accept only original scientific work",
    },
    {
      kind: "paragraph",
      runs: [
        t(
          examples.length === 1
            ? "The journals where I have published my work accept only original scientific work, as supported by the example below."
            : `The journals where I have published my work accept only original scientific work, as supported by ${examples.length} examples below.`,
        ),
      ],
    },
  ];

  examples.forEach((example, position) => {
    blocks.push({ kind: "heading", level: 4, numbered: false, text: `Example ${position + 1}: ${example.name}` });
    blocks.push({
      kind: "paragraph",
      runs: [
        t(`I published ${pubPhrase(example.pubs.length)} in ${example.name}`),
        ...cite([...new Set(example.pubs.flatMap((pub) => pub.evidenceItemIds))]),
        t(`. ${policyLeadIn(position, example.name)}`),
        ...quoteRuns(example.quote!.text, example.quote!.emphasis),
        t(" ["),
        exhibit([example.quote!.sourceId]),
        t(`]. ${originalityConclusion(position, example.name, example.pubs.length)}`),
      ],
    });
  });

  blocks.push({
    kind: "paragraph",
    runs: [
      t(
        examples.length === 1
          ? `Based on the evidence provided, my publication in ${examples[0]!.name} serves as an example of my original scientific contribution, as this journal exclusively accepts original research work.`
          : `Based on the evidence provided, my publications in journals such as ${oxfordList(examples.map((example) => example.name))} serve as examples of my original scientific contribution, as these journals exclusively accept original research work.`,
      ),
    ],
  });

  return blocks;
}

export function uscisAcknowledgmentBlocks(input: DraftInput): DraftBlock[] {
  const list = findings(input, "original_contributions", [
    "publication_originality",
    "letters_novelty",
    "acceptance_originality",
    "partial_acknowledgment",
  ]);

  if (list.length === 0) {
    return [];
  }

  const count = publicationIndex(input.rowsByTable.publications ?? []).size;
  const papers = plural(count, "paper");
  const blocks: DraftBlock[] = [
    { kind: "heading", level: 3, text: "USCIS acknowledged my original scientific contribution" },
  ];

  list.forEach((finding, position) => {
    const lead =
      position === 0
        ? `${officerName(input)}, who evaluated my previous I-140 petition concluded, `
        : `${officerName(input)} noted, `;
    const pubsCite: TextRun[] = [t(" ["), { text: "", tableRef: "publications" }, t("]")];
    let tail: TextRun[];
    let pull: string | null = null;

    switch (finding.kind) {
      case "publication_originality":
        pull = `Since publication alone may serve as evidence of originality, and I have published ${papers} in scientific journals, it appears that USCIS finds merit in the originality of my research contribution.`;
        tail = [t(` I have published ${papers} in scientific journals`), ...pubsCite, t(`. ${pull}`)];
        break;
      case "partial_acknowledgment":
        tail = [
          t(
            " Since the officer acknowledged the originality of my work in the previous decision, USCIS has already recognized the merit of my original research contributions.",
          ),
        ];
        break;
      case "letters_novelty":
        tail = [
          t(
            " Since the USCIS acknowledges that the expert opinion letters reflect the novelty of the projects I worked on, I conclude that USCIS recognizes the merit in the originality of my research contributions.",
          ),
        ];
        break;
      default:
        tail = [
          t(` I have published ${papers} in scientific journals`),
          ...pubsCite,
          t(
            `. Since USCIS views the acceptance of a publication as evidence that the research contributes new information to the body of knowledge, and I have published ${plural(count, "research paper")}, it follows that my publications meet USCIS’s standard for ‘original scientific contributions.’`,
          ),
        ];
    }

    blocks.push({ kind: "heading", level: 4, numbered: false, text: `Example #${position + 1}:` });
    blocks.push({
      kind: "paragraph",
      runs: [t(lead), ...quoteRuns(finding.quote, finding.emphasis), ...decisionCite(input, finding.decisionId), t("."), ...tail],
      aside: uscisLogo(input),
    });

    if (pull) {
      blocks.push({ kind: "pullquote", runs: [t(`“${pull}”`)] });
    }
  });

  return blocks;
}

export type { DraftWarning };

/** Most conferences shown as originality examples (IV.A2). */
export const MAX_CONFERENCE_EXAMPLES = 3;

/**
 * IV.A2, conferences: the meetings the petitioner presented at whose own call
 * for abstracts requires original, unpublished work (quoted word for word by
 * the conferences job, with the guidelines page as the exhibit).
 */
export function conferenceOriginalityBlocks(input: DraftInput, afterJournals = true): DraftBlock[] {
  const conferences = new Map<string, { name: string; years: Set<string>; evidence: string[] }>();

  for (const row of rows(input, "presentations")) {
    const name = row.values.conference?.trim() ?? "";
    const key = normalizeText(name);

    if (!key) continue;

    const entry = conferences.get(key) ?? { name, years: new Set<string>(), evidence: [] };
    const pdf = row.values.presentation_pdf?.trim();

    if (row.values.year) entry.years.add(row.values.year.trim());
    entry.evidence.push(...(pdf ? [pdf] : row.evidenceItemIds.slice(0, 1)));
    conferences.set(key, entry);
  }

  const examples = [...conferences.entries()]
    .map(([key, entry]) => ({ ...entry, quote: registryQuotes(input, "conference", key, "originality")[0] }))
    .filter((entry) => entry.quote)
    .slice(0, MAX_CONFERENCE_EXAMPLES);

  if (examples.length === 0) {
    return [];
  }

  const lead = afterJournals ? "Likewise, the" : "The";
  const blocks: DraftBlock[] = [
    ...(afterJournals ? [] : [{ kind: "heading" as const, level: 3 as const, text: "The conferences where I presented my findings accept only original scientific work" }]),
    {
      kind: "paragraph",
      runs: [
        t(
          examples.length === 1
            ? `${lead} scientific conference where I presented my research accepts only original work, as the example below shows.`
            : `${lead} scientific conferences where I presented my research accept only original work, as the ${numberWordLocal(examples.length)} examples below show.`,
        ),
      ],
    },
  ];

  examples.forEach((example, position) => {
    const years = [...example.years].sort();
    blocks.push({ kind: "heading", level: 4, numbered: false, text: `Conference example ${position + 1}: ${example.name}` });
    blocks.push({
      kind: "paragraph",
      runs: [
        t(`I presented my work at ${example.name}${years.length > 0 ? ` (${oxfordList(years)})` : ""}`),
        ...cite([...new Set(example.evidence)]),
        t(". The conference’s submission guidelines state, "),
        ...quoteRuns(example.quote!.text, example.quote!.emphasis),
        t(" ["),
        exhibit([example.quote!.sourceId]),
        t(`]. Since ${example.name} accepts only original work, the acceptance of my abstract for presentation is further evidence of the originality of my research.`),
      ],
    });
  });

  return blocks;
}

function numberWordLocal(value: number): string {
  return ["zero", "one", "two", "three", "four", "five"][value] ?? String(value);
}
