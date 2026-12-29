import type { DraftBlock, EvidenceRow, TextRun } from "@/lib/types";
import type { DraftInput } from "../context";
import { exhibit, quoteRuns, t } from "../runs";
import { NEEDS_INPUT_TEXT } from "../publications";
import { normalizeJournalName } from "@/lib/research/journals";
import { formatPercent, publicationIndex, rankingNumbers } from "@/lib/pipeline/views";
import { institutionKey } from "@/lib/pipeline/affiliation";
import { normalizeText, oxfordList } from "@/lib/pipeline/text";
import { parseEmphasis } from "@/lib/quotes/match";
import { verificationKey } from "@/lib/quotes/fields";
import { getStandardQuote, standardEvidenceIds, standardReferenceTag } from "@/lib/references/standard";
import { numberWord } from "@/lib/records/claims";
import { argumentFor } from "../argument/slots";
import { averageBelow, cite, logoImage, plainName, plural, uscisLogo, registryQuotes, rows, usable, warn } from "./part1";

/**
 * Part 2 (V sustained acclaim, VI top of the field) and VII prospective
 * benefit, in the reference petition's wording. Comparisons are computed
 * from the stored numbers and stated only when true.
 */

// --- helpers ------------------------------------------------------------------------

function num(value: string | undefined): number | null {
  const raw = (value ?? "").trim();
  const parsed = Number(raw);

  return raw !== "" && Number.isFinite(parsed) ? parsed : null;
}

function quoteOk(row: EvidenceRow, field: string): boolean {
  return Boolean(row.values[field]?.trim()) && usable(row.values[verificationKey(field)]);
}

function fieldQuote(row: EvidenceRow, field: string, emphasisField: string, evidenceField?: string): TextRun[] {
  // Row-sourced quotes are verified against every PDF on the row, so all are cited.
  const ids = evidenceField ? [row.values[evidenceField] ?? ""].filter(Boolean) : row.evidenceItemIds;

  return [...quoteRuns(row.values[field]!.trim(), parseEmphasis(row.values[emphasisField])), ...cite(ids)];
}

function refCite(input: DraftInput, referenceId: string, what: string): TextRun[] {
  const ids = standardEvidenceIds(input.evidence, referenceId);

  if (ids.length === 0) {
    warn(input, `Attach ${what} in Your record → Reference library.`);
  }

  return cite(ids.slice(0, 1));
}

function standard(referenceId: string, quoteId: string): TextRun[] {
  const quote = getStandardQuote(referenceId, quoteId)!;

  return quoteRuns(quote.text, quote.emphasis);
}

function inputCite(input: DraftInput, inputs: Record<string, string>, id: string, what: string): TextRun[] {
  const value = inputs[id]?.trim() ?? "";

  if (!value) {
    warn(input, `Attach ${what}.`);
  }

  return cite(value ? [value] : []);
}

function optionalTable(id: string): TextRun {
  return { text: "", tableRef: id, optionalRef: true };
}

/** 1st, 2nd, 3rd, 4th, 11th, 12th, 13th, 21st, 72nd, 91st ... */
export function ordinalSuffix(value: number): string {
  const mod100 = value % 100;

  if (mod100 >= 11 && mod100 <= 13) {
    return `${value}th`;
  }

  return `${value}${{ 1: "st", 2: "nd", 3: "rd" }[value % 10] ?? "th"}`;
}

function capitalized(value: string): string {
  return value.charAt(0).toUpperCase() + value.slice(1);
}

function countPhrase(count: number, singular: string, pluralForm = `${singular}s`): string {
  return `${count} ${count === 1 ? singular : pluralForm}`;
}

/** "1 paper in the year 2008; 2 papers in the year 2012" (year order). */
function perYear(years: string[], noun: string, form: "published" | "reviewed"): string {
  const counts = new Map<string, number>();

  for (const year of years) {
    counts.set(year, (counts.get(year) ?? 0) + 1);
  }

  return [...counts.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([year, count]) =>
      form === "published"
        ? `${countPhrase(count, noun)} in the year ${year}`
        : `in ${year}, I reviewed ${countPhrase(count, noun)}`,
    )
    .join("; ");
}

// --- V. Sustained acclaim ------------------------------------------------------------------

export function sustainedPublicationBlocks(input: DraftInput): DraftBlock[] {
  const pubs = [...publicationIndex(input.rowsByTable.publications ?? []).values()].filter((pub) => /^\d{4}$/.test(pub.year));
  const years = pubs.map((pub) => pub.year);

  if (new Set(years).size < 2) {
    return [];
  }

  const first = [...years].sort()[0]!;

  return [
    { kind: "heading", level: 3, text: "Sustained publications in international journals" },
    {
      kind: "paragraph",
      runs: [
        t(`I have been regularly publishing my research findings in peer-reviewed, international journals since ${first}`),
        { text: "", optionalRefs: { tables: ["publications"], figures: ["sustained_timeline"] } },
        t(`. I published ${perYear(years, "paper", "published")}. This observation indicates that I enjoy sustained international acclaim.`),
      ],
    },
  ];
}

export function sustainedReviewBlocks(input: DraftInput): DraftBlock[] {
  const reviews = rows(input, "manuscript_reviews").filter((row) => /^\d{4}$/.test(row.values.year?.trim() ?? ""));
  const years = reviews.map((row) => row.values.year!.trim());

  if (reviews.length < 2) {
    return [];
  }

  const blocks: DraftBlock[] = [
    {
      kind: "heading",
      level: 3,
      text: "Sustained invitations to review manuscripts submitted to prestigious, international journals",
    },
    {
      kind: "paragraph",
      runs: [
        t("I have been repeatedly invited to review manuscripts submitted to prestigious, international journals"),
        { text: "", optionalRefs: { tables: ["reviews"], figures: ["sustained_timeline"] } },
        t(
          `. ${capitalized(perYear(years, "manuscript", "reviewed"))}. The fact that I have been repeatedly invited to review manuscripts submitted to international journals indicates that I enjoy sustained international acclaim.`,
        ),
      ],
    },
  ];

  // Examples: publishers and journals that invited me at least twice. The
  // publisher and the quotations come from the reviewers job (journal-level
  // quotes); publisher-level quotes from older records still count.
  const profiles = input.rowsByTable.journal_profiles ?? [];
  const publisherOf = new Map(profiles.map((row) => [row.values.journal_key ?? "", row.values.publisher?.trim() ?? ""]));
  const reviewEvidence = (list: EvidenceRow[]) =>
    [...new Set(list.flatMap((row) => (row.values.completion_pdf?.trim() ? [row.values.completion_pdf.trim()] : row.evidenceItemIds.slice(0, 1))))];
  const byJournal = new Map<string, { name: string; rows: EvidenceRow[] }>();

  for (const row of reviews) {
    const key = normalizeJournalName(row.values.journal ?? "");
    const entry = byJournal.get(key) ?? { name: row.values.journal!.trim(), rows: [] };
    entry.rows.push(row);
    byJournal.set(key, entry);
  }

  const byPublisher = new Map<string, { name: string; journals: string[]; rows: EvidenceRow[] }>();

  for (const [key, entry] of byJournal) {
    const publisher = publisherOf.get(key) ?? "";

    if (!publisher) continue;

    const group = byPublisher.get(normalizeText(publisher)) ?? { name: publisher, journals: [], rows: [] };
    group.journals.push(key);
    group.rows.push(...entry.rows);
    byPublisher.set(normalizeText(publisher), group);
  }

  const covered = new Set<string>();
  let example = 0;

  for (const [publisherKey, group] of byPublisher) {
    const quote =
      group.journals.map((key) => registryQuotes(input, "journal", key, "reviewer_criteria")[0]).find(Boolean) ??
      registryQuotes(input, "publisher", publisherKey, "reviewer_criteria")[0];

    // A publisher example needs several of its journals and a quotation.
    if (!quote || group.journals.length < 2 || group.rows.length < 2) {
      continue;
    }

    group.journals.forEach((key) => covered.add(key));
    example += 1;
    const certificate = rows(input, "publisher_profiles")
      .find((row) => normalizeText(row.values.publisher ?? "") === publisherKey)
      ?.values.reviewer_certificate?.trim();
    const name = group.name;

    blocks.push({ kind: "heading", level: 4, numbered: false, text: `Example ${example}: ${name} Journals` });
    blocks.push({
      kind: "paragraph",
      runs: [
        t(`I have been repeatedly invited – ${numberWord(group.rows.length)} times so far – to review manuscripts submitted to ${name} journals`),
        ...cite(certificate ? [certificate] : reviewEvidence(group.rows)),
        t(". "),
        ...quoteRuns(quote.text, quote.emphasis),
        t(" ["),
        exhibit([quote.sourceId]),
        t(
          `]. Given that ${name} relies on reviewers selected according to the criteria quoted above, my repeated invitations to review manuscripts for these journals serve as a testament to the editors’ recognition of my expertise. Therefore, I respectfully request that these repeated invitations to review manuscripts submitted to ${name} journals be considered as evidence of sustained international acclaim.`,
        ),
      ],
    });
  }

  for (const [key, entry] of byJournal) {
    const quote = registryQuotes(input, "journal", key, "expert_review")[0];

    if (covered.has(key) || entry.rows.length < 2 || !quote) {
      continue;
    }

    example += 1;
    blocks.push({ kind: "heading", level: 4, numbered: false, text: `Example ${example}: ${entry.name}` });
    blocks.push({
      kind: "paragraph",
      runs: [
        t(`I have been repeatedly invited – ${numberWord(entry.rows.length)} times so far – to review manuscripts submitted to ${entry.name}`),
        optionalTable("reviews"),
        t(". "),
        ...quoteRuns(quote.text, quote.emphasis),
        t(" ["),
        exhibit([quote.sourceId]),
        t(
          `]. Since the reviewers of ${entry.name} are experts in the field, and I was repeatedly invited to review manuscripts submitted to this journal, it follows that ${entry.name} acclaims me as an expert in my field. The fact that I was repeatedly invited to review manuscripts submitted to such a renowned, international journal indicates that I enjoy sustained international acclaim.`,
        ),
      ],
    });
  }

  return blocks;
}

/** Figure 4 in the reference: publications and reviews per year. */
export function sustainedTimelineFigure(input: DraftInput): DraftBlock[] {
  const pubYears = [...publicationIndex(input.rowsByTable.publications ?? []).values()]
    .map((pub) => pub.year)
    .filter((year) => /^\d{4}$/.test(year));
  const reviewYears = rows(input, "manuscript_reviews")
    .map((row) => row.values.year?.trim() ?? "")
    .filter((year) => /^\d{4}$/.test(year));
  const counts = (years: string[]) =>
    years.reduce<Record<string, number>>((acc, year) => ({ ...acc, [year]: (acc[year] ?? 0) + 1 }), {});
  const series = [
    // Only activity the section argues (two or more years) is charted.
    ...(new Set(pubYears).size >= 2
      ? [{ label: "Original articles published in international scientific journals", counts: counts(pubYears) }]
      : []),
    ...(reviewYears.length >= 2 ? [{ label: "Manuscripts reviewed for international journals", counts: counts(reviewYears) }] : []),
  ];

  if (series.length === 0) {
    return [];
  }

  return [
    {
      kind: "figure",
      figure: { id: "sustained_timeline", caption: "Sustained international acclaim", chart: { type: "timeline", series } },
    },
  ];
}

export function sustainedAcclaimBlocks(input: DraftInput): DraftBlock[] {
  const evidence = [...sustainedPublicationBlocks(input), ...sustainedReviewBlocks(input)];

  if (evidence.length === 0) {
    return [];
  }

  return [...sustainedTimelineFigure(input), ...evidence, ...sustainedSummary(input)];
}

/**
 * V closing: the span of the record, computed from the years entered, so the
 * section ends by tying its subsections to "sustained" acclaim.
 */
function sustainedSummary(input: DraftInput): DraftBlock[] {
  const yearsOf = (tableKey: string) =>
    rows(input, tableKey)
      .map((row) => row.values.year?.trim() ?? "")
      .filter((year) => /^\d{4}$/.test(year));
  const pubYears = new Set(yearsOf("publications"));
  const reviewYears = new Set(yearsOf("manuscript_reviews"));
  const all = [...pubYears, ...reviewYears].sort();

  if (all.length < 2 || all[0] === all[all.length - 1]) {
    return [];
  }

  const parts = [
    pubYears.size > 1 ? `published peer-reviewed research in ${numberWord(pubYears.size)} different years` : "",
    reviewYears.size > 1 ? `been invited to review manuscripts in ${numberWord(reviewYears.size)} different years` : "",
  ].filter(Boolean);

  if (parts.length === 0) {
    return [];
  }

  const list = parts.length > 1 ? `${parts.slice(0, -1).join(", ")} and ${parts[parts.length - 1]}` : parts[0]!;

  return [
    {
      kind: "paragraph",
      runs: [
        t(
          `In summary, between ${all[0]} and ${all[all.length - 1]} I have ${list}. Recognition that has continued over ${Number(all[all.length - 1]) - Number(all[0]) + 1} years, rather than a single moment of attention, indicates that I enjoy sustained national and international acclaim.`,
        ),
      ],
    },
  ];
}

// --- VI. Top of the field ----------------------------------------------------------------

function institutionProfile(input: DraftInput, name: string): EvidenceRow | undefined {
  const key = institutionKey(name);

  return (input.rowsByTable.institutions ?? []).find((row) => row.values.institution_key === key);
}

/**
 * Earlier positions (employment history from the CV) at institutions whose
 * Carnegie research-activity classification or QS ranking is confirmed by a
 * filed page: "Previously, I worked as … at …, which is …".
 */
function pastLeadingPositions(input: DraftInput, currentEmployer: string) {
  const currentKey = institutionKey(currentEmployer);
  const seen = new Set<string>([currentKey]);
  const result: { employer: string; carnegie: boolean; logo?: string; runs: TextRun[] }[] = [];
  const positions = rows(input, "employment_history")
    .filter((row) => row.values.current !== "yes" && row.values.employer?.trim())
    .sort((a, b) => (b.values.end || b.values.start || "").localeCompare(a.values.end || a.values.start || ""));

  for (const row of positions) {
    const employer = row.values.employer!.trim();
    const key = institutionKey(employer);

    if (seen.has(key)) continue;

    seen.add(key);
    const profile = institutionProfile(input, employer);
    const carnegie = profile?.values.carnegie?.trim();
    const ranking = profile?.values.world_ranking?.trim();
    const evidence = carnegie ? profile?.values.carnegie_evidence : profile?.values.ranking_evidence;

    if ((!carnegie && !ranking) || !evidence) continue;

    const span = [row.values.start?.trim(), row.values.end?.trim()].filter(Boolean).join("–");
    result.push({
      employer,
      carnegie: Boolean(carnegie),
      logo: profile?.values.logo,
      runs: [
        t(`Previously, I worked as ${row.values.title?.trim() || "a researcher"} at ${employer}${span ? ` (${span})` : ""}`),
        t(carnegie ? `, which is recognized as having ${carnegie.toLowerCase()} by the Carnegie Classification of Institutions of Higher Education` : `, which is ranked ${ranking}`),
        ...cite([evidence]),
        t("."),
      ],
    });
  }

  return result;
}

export function leadingInstitutionBlocks(input: DraftInput): DraftBlock[] {
  const record = input.profile.record;
  const employer = record?.employer?.trim();

  if (!employer) {
    return [];
  }

  const profile = institutionProfile(input, employer);
  const carnegie = profile?.values.carnegie?.trim();
  const ranking = profile?.values.world_ranking?.trim();
  const past = pastLeadingPositions(input, employer);

  if (!carnegie && !ranking) {
    if (past.length === 0) {
      warn(
        input,
        `No confirmed Carnegie Classification (U.S.) or QS ranking was found for ${employer}: press Run on this section, or correct your positions if the CV was read wrong.`,
        false,
      );

      return [];
    }

    // Only earlier positions qualify: argue those.
    return [
      { kind: "heading", level: 3, text: "My employment and research experience with leading institutions in the field" },
      ...past.map((entry) => ({ kind: "paragraph" as const, runs: entry.runs, aside: logoImage(entry.logo) })),
      {
        kind: "paragraph",
        runs: [
          t("USCIS Policy Manual reads: "),
          ...standard("uscis_pm_final_merits", past.some((entry) => entry.carnegie) ? "us_leading_institution" : "foreign_leading_institution"),
          ...refCite(input, "uscis_pm_final_merits", "the USCIS Policy Manual excerpt (Final Merits Determination)"),
          t("."),
        ],
      },
      {
        kind: "paragraph",
        runs: [
          t(
            `Given that the USCIS Policy Manual states that employment or research experience with leading institutions can be a positive factor in demonstrating that a person is among the top percentage in their field, I respectfully request that my research experience at ${oxfordList(past.map((entry) => entry.employer))} be considered a positive factor in demonstrating that I am among the top percentage in my field, in accordance with the USCIS Policy Manual directive.`,
          ),
        ],
      },
    ];
  }

  const employmentCite = cite(record?.employmentLetterId ? [record.employmentLetterId] : []);
  const status = carnegie
    ? [t(`, which is recognized as having ${carnegie.toLowerCase()} by the Carnegie Classification of Institutions of Higher Education`), ...cite([profile?.values.carnegie_evidence ?? ""].filter(Boolean))]
    : [t(`, which is ranked ${ranking}`), ...cite([profile?.values.ranking_evidence ?? ""].filter(Boolean))];
  const lead = `I am currently employed as ${record?.jobTitle || NEEDS_INPUT_TEXT} at ${employer}`;

  if (carnegie && !profile?.values.carnegie_evidence) {
    warn(input, `Attach evidence of ${employer}’s Carnegie Classification.`);
  }

  if (!carnegie && !profile?.values.ranking_evidence) {
    warn(input, `Attach evidence of ${employer}’s world ranking.`);
  }

  return [
    { kind: "heading", level: 3, text: "My employment and research experience with leading institutions in the field" },
    { kind: "paragraph", runs: [t(lead), ...employmentCite, ...status, t(".")], aside: logoImage(profile?.values.logo) },
    ...past.map((entry) => ({ kind: "paragraph" as const, runs: entry.runs, aside: logoImage(entry.logo) })),
    {
      kind: "paragraph",
      runs: [
        t("USCIS Policy Manual reads: "),
        ...standard("uscis_pm_final_merits", carnegie ? "us_leading_institution" : "foreign_leading_institution"),
        ...refCite(input, "uscis_pm_final_merits", "the USCIS Policy Manual excerpt (Final Merits Determination)"),
        t("."),
      ],
    },
    {
      kind: "paragraph",
      runs: [
        t(
          carnegie
            ? `Given that the USCIS Policy Manual states that employment or research experience with leading institutions, such as U.S. universities recognized for high or very high research activity by the Carnegie Classification of Institutions of Higher Education, can be a positive factor in demonstrating that a person is among the top percentage in their field, and the fact that I am employed by ${employer}, which is recognized for ${carnegie.toLowerCase()} by the Carnegie Classification, I respectfully request that my employment at ${employer} be considered a positive factor in demonstrating that I am among the top percentage in my field, in accordance with the USCIS Policy Manual directive.`
            : `Given that the USCIS Policy Manual states that employment or research experience with a university that is highly regarded according to a widely recognized metric such as the QS World University Rankings can be a positive factor in demonstrating that a person is among the top percentage in their field, and the fact that I am employed by ${employer}, which is ranked ${ranking}, I respectfully request that my employment at ${employer} be considered a positive factor in demonstrating that I am among the top percentage in my field, in accordance with the USCIS Policy Manual directive.`,
        ),
      ],
    },
    {
      kind: "pullquote",
      runs: [
        t(
          carnegie
            ? `“I am currently employed as ${record?.jobTitle || NEEDS_INPUT_TEXT} at ${employer}, which is recognized as having ${carnegie.toLowerCase()} by the Carnegie Classification of Institutions of Higher Education”`
            : `“I am currently employed as ${record?.jobTitle || NEEDS_INPUT_TEXT} at ${employer}, which is ranked ${ranking}”`,
        ),
      ],
    },
  ];
}

/** Highest acceptance rate presented as "very selective" (VI.C). */
export const MAX_SELECTIVE_ACCEPTANCE = 50;

export function acceptanceRateBlocks(input: DraftInput): DraftBlock[] {
  const published = new Set(
    [...publicationIndex(input.rowsByTable.publications ?? []).values()].map((pub) => normalizeJournalName(pub.journal)),
  );
  // Only journals with a documented, low acceptance rate (50% or less) are
  // "very selective"; the rate page found by the rates job is the exhibit.
  const journals = (input.rowsByTable.journal_profiles ?? [])
    .filter(
      (row) =>
        published.has(row.values.journal_key ?? "") &&
        num(row.values.acceptance_rate) !== null &&
        num(row.values.acceptance_rate)! <= MAX_SELECTIVE_ACCEPTANCE &&
        Boolean(row.values.acceptance_evidence?.trim()),
    )
    .sort((a, b) => num(a.values.acceptance_rate)! - num(b.values.acceptance_rate)!);

  if (journals.length === 0) {
    return [];
  }

  const rates = journals.map((row) => num(row.values.acceptance_rate)!);
  const anyDerived = journals.some((row) => row.values.acceptance_from_rejection === "yes");
  const blocks: DraftBlock[] = [
    { kind: "heading", level: 3, text: "I published my findings in very selective journals" },
    {
      kind: "paragraph",
      runs: [
        t(
          journals.length === 1
            ? `I have successfully published my findings in a highly selective journal with a very low acceptance rate. The acceptance rate of ${journals[0]!.values.journal}, where my research has been published, is ${rates[0]}% [`
            : `I have successfully published my findings in several highly selective journals, each with very low acceptance rates. The acceptance rates of the journals where my research has been published range from ${rates[0]}% to ${rates[rates.length - 1]}% [`,
        ),
        { text: "", tableRef: "acceptance_rates" },
        t("]."),
      ],
    },
    {
      kind: "table",
      table: {
        id: "acceptance_rates",
        caption: "I published my findings in very selective journals",
        headers: ["No", "Journal", "Acceptance Rate", "Evidence"],
        rows: journals.map((row, position) => [
          [t(`${position + 1}`)],
          [t(row.values.journal ?? "")],
          [t(`${row.values.acceptance_rate}%${row.values.acceptance_from_rejection === "yes" ? "*" : ""}`)],
          [exhibit([row.values.acceptance_evidence ?? ""].filter(Boolean))],
        ]),
      },
    },
  ];

  if (anyDerived) {
    blocks.push({ kind: "paragraph", runs: [t("*Acceptance rate calculated from the journal’s rejection rate.", { italic: true })] });
  }

  return blocks;
}

interface RankedJournal {
  name: string;
  row: EvidenceRow;
  percent: number;
  rank: number;
  total: number;
}

function rankedJournals(input: DraftInput, keys: Set<string>): RankedJournal[] {
  return (input.rowsByTable.journal_rankings ?? [])
    .filter((row) => keys.has(row.values.journal_key ?? ""))
    .flatMap((row) => {
      const numbers = rankingNumbers(row);

      if (!numbers || !row.values.category || row.evidenceItemIds.length === 0) {
        return [];
      }

      return [{ name: row.values.journal ?? "", row, percent: numbers.percent, rank: numbers.rank, total: numbers.total }];
    })
    .sort((a, b) => a.percent - b.percent);
}

/**
 * Google Scholar Metrics ranks: found by the scholar job on the journal's
 * ranking row (with the captured category page); ranks typed earlier on the
 * journal profile still count. Only ranks with their page filed are used.
 */
function scholarRanks(input: DraftInput, keys: Set<string>): EvidenceRow[] {
  const usable = (row: EvidenceRow) =>
    keys.has(row.values.journal_key ?? "") && num(row.values.gs_rank) !== null && Boolean(row.values.gs_category?.trim()) && Boolean(row.values.gs_evidence?.trim());
  const found = (input.rowsByTable.journal_rankings ?? []).filter(usable);
  const foundKeys = new Set(found.map((row) => row.values.journal_key));
  const typed = (input.rowsByTable.journal_profiles ?? []).filter((row) => usable(row) && !foundKeys.has(row.values.journal_key));

  return [...found, ...typed].sort((a, b) => num(a.values.gs_rank)! - num(b.values.gs_rank)!);
}

/** VI.D (published) and VI.F (reviewed): Scimago and Google Scholar tables. */
function rankingSection(
  input: DraftInput,
  keys: Set<string>,
  options: { kind: "published" | "reviewed"; heading: string; scimagoId: string; scholarId: string },
): DraftBlock[] {
  const scimago = rankedJournals(input, keys);
  const scholar = scholarRanks(input, keys);

  if (scimago.length === 0 && scholar.length === 0) {
    return [];
  }

  const unranked = [...keys].filter((key) => !scimago.some((entry) => entry.row.values.journal_key === key)).length;

  // Published journals are already flagged by the pipeline check (blocking).
  if (unranked > 0 && options.kind === "reviewed") {
    warn(
      input,
      `${countPhrase(unranked, "journal")} you reviewed for ${unranked === 1 ? "has" : "have"} no complete Scimago ranking with the printed page attached, so ${unranked === 1 ? "it is" : "they are"} not listed.`,
      false,
    );
  }

  const blocks: DraftBlock[] = [{ kind: "heading", level: 3, text: options.heading }];
  const scimagoBlocks: DraftBlock[] = [];
  const scholarBlocks: DraftBlock[] = [];

  if (scimago.length > 0) {
    const best = scimago[0]!;
    const min = formatPercent(scimago[0]!.percent);
    const max = formatPercent(scimago[scimago.length - 1]!.percent);
    const tops = scimago.length === 1 ? `the top ${min}%` : `the top ${min}% to top ${max}%`;

    scimagoBlocks.push({
      kind: "paragraph",
      runs:
        options.kind === "published"
          ? [
              t("I published my research findings in top-ranking journals, as summarized in "),
              { text: "", tableRef: options.scimagoId },
              t(
                `. In terms of percentage, ${scimago.length === 1 ? "this top-ranking journal belongs" : "these top-ranking journals belong"} to ${tops} of journals in ${scimago.length === 1 ? "its Scimago subject category" : "their Scimago subject categories"}. For example, ${best.name} is ranked ${best.rank} of the ${best.total.toLocaleString("en-US")} journals in its category (${best.row.values.category}). Proportionately, such top-ranking journals publish papers authored by a correspondingly small percentage of authors working in the field of ${input.profile.field}. Therefore, my publications in top-ranking journals indicate that I am one of the very small percentage who rose to the very top of the field of endeavor.`,
              ),
            ]
          : [
              t("As indicated by "),
              { text: "", tableRef: options.scimagoId },
              t(
                `, I have been invited to review manuscripts submitted to top-ranking journals, which, in terms of percentage, belong to ${tops} of journals in ${scimago.length === 1 ? "its Scimago subject category" : "their Scimago subject categories"}. These invitations to review reflect my standing as one of the distinguished researchers who have risen to the pinnacle of the field, further highlighting my contributions and expertise in ${input.profile.field}.`,
              ),
            ],
    });
    scimagoBlocks.push({
      kind: "table",
      table: {
        id: options.scimagoId,
        caption:
          options.kind === "published"
            ? "I published my findings in top-ranking journals (Data Source: Scimago)"
            : "I reviewed manuscripts submitted to top-ranking journals (Data Source: Scimago)",
        headers: ["No", "Journal", "Subject area", "Year", "Rank", "Percentage", "Evidence"],
        rows: scimago.map((entry, position) => [
          [t(`${position + 1}`)],
          [t(entry.name)],
          [t(entry.row.values.category ?? "")],
          [t(entry.row.values.year ?? "")],
          [t(`${entry.rank}/${entry.total}`)],
          [t(formatPercent(entry.percent))],
          [exhibit(entry.row.evidenceItemIds)],
        ]),
      },
    });
  }

  if (scholar.length > 0) {
    const first = num(scholar[0]!.values.gs_rank)!;
    const last = num(scholar[scholar.length - 1]!.values.gs_rank)!;
    const ranks = first === last ? `#${first}` : `#${first} to #${last}`;

    scholarBlocks.push({
      kind: "paragraph",
      runs: [
        t(
          options.kind === "published"
            ? "In order to rigorously analyze the ranking of the journals where I published my research findings, I used another independent, objective source – Google Scholar. "
            : "To analyze the ranking of the journals which have invited me to review manuscripts, I used an independent, objective source – Google Scholar. ",
        ),
        ...standard("google_scholar_metrics", "about"),
        ...refCite(input, "google_scholar_metrics", "the Google Scholar Metrics help page"),
        t(". As shown in "),
        { text: "", tableRef: options.scholarId },
        t(
          `, ${options.kind === "published" ? "I published my findings in top-ranking journals" : "I have been invited to review manuscripts submitted to top-ranking journals"}. In terms of ranking, ${scholar.length === 1 ? "this journal is" : "these journals are"} ranked ${ranks} in ${scholar.length === 1 ? "its Google Scholar category" : "their Google Scholar categories"}.`,
        ),
      ],
    });
    scholarBlocks.push({
      kind: "table",
      table: {
        id: options.scholarId,
        caption:
          options.kind === "published"
            ? "I published my findings in top-ranking journals (Data Source: Google Scholar)"
            : "I reviewed manuscripts for top-ranking journals (Data Source: Google Scholar)",
        headers: ["No", "Journal", "Subject area", "Rank", "Evidence"],
        rows: scholar.map((row, position) => [
          [t(`${position + 1}`)],
          [t(row.values.journal ?? "")],
          [t(row.values.gs_category ?? "")],
          [t(row.values.gs_rank ?? "")],
          [exhibit([row.values.gs_evidence ?? ""].filter(Boolean))],
        ]),
      },
    });
  }

  // Reviewed journals lead with Google Scholar, published ones with Scimago.
  blocks.push(...(options.kind === "reviewed" ? [...scholarBlocks, ...scimagoBlocks] : [...scimagoBlocks, ...scholarBlocks]));

  if (scimago.length > 0 && scholar.length > 0) {
    const conclusion =
      options.kind === "published"
        ? "Regardless of the portals used as a source of journal ranking – SCImago or Google Scholar – the conclusion remains the same: The journals where I published my findings are top-ranking journals."
        : "Irrespective of the source of journal ranking, be it SCImago or Google Scholar, the consistent finding remains unchanged: the journals in which I have been invited to review the manuscripts are top-ranking journals.";
    const followUp =
      options.kind === "reviewed"
        ? " These highly regarded publications typically extend invitations to experts in the field, and thus, being invited to review manuscripts in such top-ranking journals signifies that I belong to the exclusive group of individuals who have reached the pinnacle of achievement in my field."
        : "";
    blocks.push({ kind: "paragraph", runs: [t(conclusion + followUp)] });
    blocks.push({ kind: "pullquote", runs: [t(`“${conclusion}”`)] });
  }

  return blocks;
}

function journalKeys(rowsList: EvidenceRow[]): Set<string> {
  return new Set(rowsList.map((row) => normalizeJournalName(row.values.journal ?? "")).filter(Boolean));
}

export function publishedRankingBlocks(input: DraftInput): DraftBlock[] {
  return rankingSection(input, journalKeys(input.rowsByTable.publications ?? []), {
    kind: "published",
    heading: "I published my findings in top-ranking journals",
    scimagoId: "journal_rankings",
    scholarId: "scholar_rankings",
  });
}

export function reviewedRankingBlocks(input: DraftInput): DraftBlock[] {
  return rankingSection(input, journalKeys(input.rowsByTable.manuscript_reviews ?? []), {
    kind: "reviewed",
    heading: "I reviewed manuscripts submitted to top-ranking journals",
    scimagoId: "reviewed_rankings",
    scholarId: "reviewed_scholar_rankings",
  });
}

export function beamplotBlocks(input: DraftInput): DraftBlock[] {
  const index = publicationIndex(input.rowsByTable.publications ?? []);
  const aboveMedian = (input.rowsByTable.publication_metrics ?? [])
    // Above-median papers only: the section argues highly cited work.
    .filter((row) => index.has(row.values.pub_row_id ?? "") && (num(row.values.beamplot_percentile) ?? 0) >= 50)
    .map((row) => ({ pub: index.get(row.values.pub_row_id!)!, percentile: num(row.values.beamplot_percentile)! }))
    .sort((a, b) => b.percentile - a.percentile);
  // The heading states the weakest listed paper's standing, so list the papers
  // in the top quarter when there are any (else every above-median paper).
  const topQuarter = aboveMedian.filter((entry) => entry.percentile >= 75);
  const listed = topQuarter.length > 0 ? topQuarter : aboveMedian;

  if (listed.length === 0) {
    return [];
  }

  const evidence = input.inputs.beamplot_evidence?.trim();

  if (!evidence) {
    warn(input, "The citation-percentile printout is not filed yet: press Run on this section.");
  }

  const min = Math.round(listed[listed.length - 1]!.percentile);
  const max = Math.round(listed[0]!.percentile);

  return [
    {
      kind: "heading",
      level: 3,
      text: `Citation percentiles reveal my publications belong to the top ${100 - min}% of the articles with most citations`,
    },
    {
      kind: "paragraph",
      runs: [
        t("A citation percentile shows how often an article has been cited compared with articles of the same field and publication year. "),
        ...standard("bornmann_marx_2013", "percentile"),
        ...refCite(input, "bornmann_marx_2013", "Bornmann & Marx (2013) on citation percentiles"),
        t("."),
      ],
    },
    {
      kind: "paragraph",
      runs: [
        { text: "", tableRef: "beamplot" },
        t(
          listed.length === 1
            ? ` below highlights my highly cited research article, at the ${ordinalSuffix(max)} percentile (Source: OpenAlex)`
            : ` below highlights my highly cited research articles, with citation percentiles ranging from the ${ordinalSuffix(min)} to the ${ordinalSuffix(max)} percentile (Source: OpenAlex)`,
        ),
        ...cite(evidence ? [evidence] : []),
        t("."),
      ],
    },
    {
      kind: "table",
      table: {
        id: "beamplot",
        caption: "Citation percentiles of my publications (Source: OpenAlex)",
        headers: ["No", "Year", "Journal", "Title", "Citation Percentile"],
        rows: listed.map((entry, position) => [
          [t(`${position + 1}`)],
          [t(entry.pub.year)],
          [t(entry.pub.journal)],
          [t(entry.pub.title)],
          [t(`${ordinalSuffix(Math.round(entry.percentile))} Percentile`)],
        ]),
      },
    },
  ];
}

// --- VI.G Peer comparison ----------------------------------------------------------------

interface Peer {
  name: string;
  title: string;
  institution: string;
  country: string;
  papers: number;
  citations: number;
  h: number;
  profile?: EvidenceRow;
}

function isUs(country: string): boolean {
  return /^(usa|u\.s\.a?\.?|united states( of america)?)$/i.test(country.trim());
}

export function peerComparisonBlocks(input: DraftInput): DraftBlock[] {
  const inputs = input.inputs;
  const myPapers = num(inputs.my_papers);
  const myCitations = num(inputs.my_citations);
  const myH = num(inputs.my_h_index);
  const peers: Peer[] = rows(input, "peers")
    .filter((row) => num(row.values.papers) !== null && num(row.values.citations) !== null && num(row.values.h_index) !== null)
    .map((row) => ({
      name: row.values.name?.trim() ?? "",
      title: row.values.title?.trim() ?? "",
      institution: row.values.institution?.trim() ?? "",
      country: row.values.country?.trim() ?? "",
      papers: num(row.values.papers)!,
      citations: num(row.values.citations)!,
      h: num(row.values.h_index)!,
      profile: institutionProfile(input, row.values.institution ?? ""),
    }));

  if (peers.length === 0 || myPapers === null || myCitations === null || myH === null) {
    if (peers.length > 0) {
      warn(input, "Your own papers, citations and h-index are not computed yet: press Run on this section.");
    }

    return [];
  }

  const avg = (values: number[]) => values.reduce((a, b) => a + b, 0) / values.length;
  const avgPapers = avg(peers.map((p) => p.papers));
  const avgCitations = avg(peers.map((p) => p.citations));
  const avgH = avg(peers.map((p) => p.h));
  const window = inputs.comparison_window?.trim();
  const comparisonCite = inputCite(input, inputs, "comparison_evidence", "the comparison of your profile with the selected researchers");
  const n = peers.length;
  const hHigher = myH > avgH;
  const anyUs = peers.some((peer) => isUs(peer.country));
  const anyIntl = peers.some((peer) => !isUs(peer.country));
  const where = anyUs && anyIntl ? " in the United States and abroad" : anyUs ? " in the United States" : " outside the United States";
  const blocks: DraftBlock[] = [
    {
      kind: "heading",
      level: 3,
      text: hHigher
        ? "My h-index is comparable to faculty members from premier institutes around the world"
        : "My research profile compared with faculty members from premier institutes around the world",
    },
    // Why this comparison group is fair (the user's accepted, checked paragraph).
    ...((): DraftBlock[] => {
      const rationale = argumentFor(input, "peer_rationale");

      return rationale ? [{ kind: "paragraph", runs: [t(rationale)] }] : [];
    })(),
    {
      kind: "figure",
      figure: {
        id: "peer_chart",
        caption: "Comparison of impact of scientific contributions",
        chart: {
          type: "peers",
          people: [
            ...peers.map((peer) => ({ name: peer.name, affiliation: peer.institution, papers: peer.papers, citations: peer.citations, h: peer.h, mine: false })),
            { name: plainName(input.profile.fullName), affiliation: input.profile.employer ?? "", papers: myPapers, citations: myCitations, h: myH, mine: true },
          ].sort((a, b) => b.h - a.h),
        },
      },
    },
    {
      kind: "table",
      table: {
        id: "peer_comparison",
        caption: `Comparative analysis of scientific contributions and their significances${window ? ` (${window})` : ""}`,
        headers: ["No", "Name", "Title", "Affiliation", "Country", "Total Publications", "Citations", "h index"],
        rows: [
          ...[...peers, { name: input.profile.fullName, title: input.profile.jobTitle ?? "", institution: input.profile.employer ?? "", country: "", papers: myPapers, citations: myCitations, h: myH, me: true }]
            .sort((a, b) => b.h - a.h)
            .map((peer, position) => {
              const me = "me" in peer;

              return [
                [t(`${position + 1}`)],
                [t(peer.name, { bold: me })],
                [t(peer.title || "—")],
                [t(peer.institution)],
                [t(peer.country)],
                [t(String(peer.papers), { bold: me })],
                [t(String(peer.citations), { bold: me })],
                [t(String(peer.h), { bold: me })],
              ];
            }),
          [[t("")], [t("Average (comparison group)", { bold: true })], [t("")], [t("")], [t("")], [t(avgPapers.toFixed(1), { bold: true })], [t(avgCitations.toFixed(1), { bold: true })], [t(avgH.toFixed(1), { bold: true })]],
        ],
      },
    },
    {
      kind: "paragraph",
      runs: [
        ...standard("vavrycuk_2018", "three_numbers"),
        ...refCite(input, "vavrycuk_2018", "Vavryčuk (2018), Fair ranking of researchers and research teams"),
        t(
          `. Therefore, I compared the profiles of ${n === 1 ? "one prominent scientist who runs a lab in an elite research institute" : `${n} prominent scientists who run their labs in elite research institutes`}${where}`,
        ),
        ...comparisonCite,
        t("."),
      ],
    },
  ];

  // VI.G1: the comparison group is at the top of the field.
  const us = peers.filter((peer) => isUs(peer.country));
  const intl = peers.filter((peer) => !isUs(peer.country));
  const usOk = us.filter((peer) => peer.profile?.values.carnegie);
  const intlOk = intl.filter((peer) => peer.profile?.values.world_ranking);
  const unsupported = us.length - usOk.length + intl.length - intlOk.length;

  if (unsupported > 0) {
    warn(
      input,
      `Add the Carnegie Classification (U.S.) or world ranking for ${unsupported === 1 ? "one comparison researcher’s institution" : `the institutions of ${unsupported} comparison researchers`} in Your record → Institutions.`,
    );
  }

  if (usOk.length > 0 || intlOk.length > 0) {
    blocks.push({ kind: "heading", level: 4, text: "Scientists selected for profile comparison are among the small percentage at the top of the field" });
  }

  if (usOk.length > 0) {
    const allVeryHigh = usOk.every((peer) => /very high/i.test(peer.profile!.values.carnegie ?? ""));
    blocks.push({ kind: "paragraph", runs: [t("American Researchers", { bold: true })] });
    blocks.push({
      kind: "paragraph",
      runs: [
        t("The USCIS Policy Manual reads, "),
        ...standard("uscis_pm_final_merits", "us_employment_short"),
        t(" USCIS Policy Manual, Volume 6, Part F, Chapter 2, B Evidence of Extraordinary Ability, 2 Final Merits Determination;"),
        ...refCite(input, "uscis_pm_final_merits", "the USCIS Policy Manual excerpt (Final Merits Determination)"),
        t("."),
      ],
    });
    blocks.push({
      kind: "table",
      table: {
        id: "us_peers",
        caption: "List of U.S. principal investigators selected for comparison with my profile",
        headers: ["No", "Name", "Title", "Affiliation", "Carnegie Classification of Institutions of Higher Education", "Evidence"],
        rows: usOk.map((peer, position) => [
          [t(`${position + 1}`)],
          [t(peer.name)],
          [t(peer.title || "—")],
          [t(peer.institution)],
          [t(peer.profile!.values.carnegie ?? "")],
          [exhibit([peer.profile!.values.carnegie_evidence ?? ""].filter(Boolean))],
        ]),
      },
    });
    blocks.push({
      kind: "paragraph",
      runs: [
        { text: "", tableRef: "us_peers" },
        t(
          ` lists the U.S. principal investigators whose profiles were chosen for comparison against my profile. As shown in `,
        ),
        { text: "", tableRef: "us_peers" },
        t(
          `, ${usOk.length === 1 ? "their university has" : `all ${numberWord(usOk.length)} of the universities have`} been recognized as having ${allVeryHigh ? "very high" : "high or very high"} research activity by the Carnegie Classification of Institutions of Higher Education. According to the USCIS Policy Manual, employment at leading institutions recognized for high or very high research activity by the Carnegie Classification of Institutions of Higher Education is a positive factor in demonstrating that an individual is among the small percentage at the top of their field. Given that ${usOk.length === 1 ? "this researcher is employed at a university" : `all ${numberWord(usOk.length)} researchers are employed at universities`} recognized for high or very high research activity by the Carnegie Classification, it follows that the American ${usOk.length === 1 ? "researcher" : "researchers"} listed in `,
        ),
        { text: "", tableRef: "us_peers" },
        t(` ${usOk.length === 1 ? "is" : "are"} among the small percentage at the top of their field.`),
      ],
    });
  }

  if (intlOk.length > 0) {
    blocks.push({ kind: "paragraph", runs: [t("International Researchers", { bold: true })] });
    blocks.push({
      kind: "paragraph",
      runs: [
        t("The USCIS Policy Manual reads, "),
        ...standard("uscis_pm_final_merits", "foreign_leading_institution"),
        t(" USCIS Policy Manual, Volume 6, Part F, Chapter 2, B Evidence of Extraordinary Ability, 2 Final Merits Determination;"),
        ...refCite(input, "uscis_pm_final_merits", "the USCIS Policy Manual excerpt (Final Merits Determination)"),
        t("."),
      ],
    });
    blocks.push({
      kind: "table",
      table: {
        id: "intl_peers",
        caption: "List of international principal investigators selected for comparison with my profile",
        headers: ["No", "Name", "Title", "Affiliation", "World University Ranking", "Evidence"],
        rows: intlOk.map((peer, position) => [
          [t(`${position + 1}`)],
          [t(peer.name)],
          [t(peer.title || "—")],
          [t(peer.institution)],
          [t(peer.profile!.values.world_ranking ?? "")],
          [exhibit([peer.profile!.values.ranking_evidence ?? ""].filter(Boolean))],
        ]),
      },
    });
    blocks.push({
      kind: "paragraph",
      runs: [
        { text: "", tableRef: "intl_peers" },
        t(
          ` lists the international principal investigators whose profiles were chosen for comparison against my profile. According to the USCIS Policy Manual, employment at leading institutions recognized by widely respected metrics such as the QS World University Rankings is a positive factor in demonstrating that an individual is among the small percentage at the top of their field. Given that ${intlOk.length === 1 ? "this researcher is employed at a top-ranked university" : `all ${numberWord(intlOk.length)} researchers are employed at top-ranked universities`}, it follows that the international ${intlOk.length === 1 ? "researcher" : "researchers"} listed in `,
        ),
        { text: "", tableRef: "intl_peers" },
        t(` ${intlOk.length === 1 ? "is" : "are"} among the small percentage at the top of their field.`),
      ],
    });
  }

  if (unsupported === 0) {
    const takenTogether = `Taken together, based on the objective evidence recommended by the USCIS Policy Manual, ${n === 1 ? "the researcher whose profile is" : n === 2 ? "both researchers whose profiles are" : `all ${n} researchers whose profiles are`} compared with mine in `;
    blocks.push({
      kind: "paragraph",
      runs: [t(takenTogether), { text: "", tableRef: "peer_comparison" }, t(` ${n === 1 ? "is" : "are"} among the small percentage at the top of the field.`)],
    });
    blocks.push({
      kind: "pullquote",
      runs: [
        t(`“Based on the objective evidence recommended by the USCIS Policy Manual, ${takenTogether.slice(takenTogether.indexOf("Manual, ") + 8)}`),
        { text: "", tableRef: "peer_comparison" },
        t(` ${n === 1 ? "is" : "are"} among the small percentage at the top of the field.”`),
      ],
    });
  }

  // VI.G2-G4: each comparison stated only as far as it is true.
  const compare = (mine: number, average: number, best: number, noun: string, label: string): DraftBlock[] => {
    if (mine <= average) {
      return [];
    }

    const span = window ? `Within the period ${window}, ` : "";
    const statement =
      mine > best
        ? `${span}I have ${label} (${mine}) than any of the well-established researchers in my field`
        : `${span}I have ${label} (${mine}) than the average of the well-established researchers in my field (${averageBelow(average, mine)})`;

    return [
      { kind: "heading", level: 4, text: noun },
      {
        kind: "paragraph",
        runs: [
          t(capitalized(statement)),
          t(" ["),
          { text: "", tableRef: "peer_comparison" },
          t("], suggesting that I am one of the small percentage who have risen to the very top of the field of endeavor."),
        ],
      },
    ];
  };

  // Only claim the group is at the top once every institution is documented.
  if (hHigher && unsupported === 0) {
    blocks.push({
      kind: "paragraph",
      runs: [
        t("The researchers listed in "),
        { text: "", tableRef: "peer_comparison" },
        t(
          " are among the small percentage at the top of their field. If my professional accomplishment matches any of these prominent researchers, it will mean that – like them – I too have risen to the very top of the field of endeavor. Analysis of several factors, including the h-index, indicates that, indeed, that is the case.",
        ),
      ],
    });
  }

  blocks.push(...compare(myPapers, avgPapers, Math.max(...peers.map((p) => p.papers)), "Number of published papers", "published more papers"));
  blocks.push(...compare(myCitations, avgCitations, Math.max(...peers.map((p) => p.citations)), "Number of Citations", "received more citations"));

  if (hHigher) {
    blocks.push({ kind: "heading", level: 4, text: "h-Index" });
    blocks.push({
      kind: "paragraph",
      runs: [
        t("Dr. J.E. Hirsch from the University of California, San Diego introduced the h-index, which, in his words, "),
        ...standard("hirsch_2005", "broad_impact"),
        t(", and "),
        ...standard("hirsch_2005", "yardstick"),
        ...refCite(input, "hirsch_2005", "Hirsch (2005), An index to quantify an individual’s scientific research output"),
        t("."),
      ],
    });
    blocks.push({
      kind: "paragraph",
      runs: [
        ...standard("uscis_pm_final_merits", "h_index"),
        t(" USCIS Policy Manual, Volume 6, Part F, Chapter 2, B Evidence of Extraordinary Ability, 2 Final Merits Determination;"),
        ...refCite(input, "uscis_pm_final_merits", "the USCIS Policy Manual excerpt (Final Merits Determination)"),
        t("."),
      ],
    });
    blocks.push({
      kind: "paragraph",
      runs: [
        t("As you can see in "),
        { text: "", tableRef: "peer_comparison" },
        t(
          `, my h-index is ${myH}, which is higher than the average h-index of ${averageBelow(avgH, myH)} calculated from the pool of these elite researchers in my field. Given the fact that `,
        ),
        ...standard("hirsch_2005", "comparable"),
        ...refCite(input, "hirsch_2005", "Hirsch (2005), An index to quantify an individual’s scientific research output"),
        t(
          ", my scientific impact is comparable to that of principal investigators from renowned universities. Furthermore, as USCIS suggests that a high h-index relative to others in the field indicates a person’s high overall standing, demonstrating that they are among the top percentage in their field, and given that my h-index is higher than the average of these elite researchers in my field, I respectfully request you to consider my h-index as further evidence of my status among the top percentage in the field.",
        ),
      ],
    });
  }

  return blocks;
}

export function topOfFieldBlocks(input: DraftInput): DraftBlock[] {
  const blocks = [
    ...leadingInstitutionBlocks(input),
    ...acceptanceRateBlocks(input),
    ...publishedRankingBlocks(input),
    ...beamplotBlocks(input),
    ...reviewedRankingBlocks(input),
    ...peerComparisonBlocks(input),
  ];
  const shown = subsectionTitles(blocks);

  if (shown.length >= 2) {
    blocks.push({
      kind: "paragraph",
      runs: [
        t(
          `Each of the ${numberWord(shown.length)} lines of evidence above, ${shown.map((title) => lowerFirst(title)).join("; ")}, independently places my work above that of most researchers in my field. Considered together, as the final merits determination requires, they show that I am among the small percentage who have risen to the very top of the field of endeavor.`,
        ),
      ],
    });
  }

  return blocks;
}

/** Level-3 subsection headings of a section, in order. */
export function subsectionTitles(blocks: DraftBlock[]): string[] {
  return blocks.flatMap((block) => (block.kind === "heading" && block.level === 3 ? [block.text.trim()] : []));
}

function lowerFirst(text: string): string {
  return /^[A-Z][a-z]/.test(text) && !/^(I|USCIS|U\.S\.)\b/.test(text) ? text.charAt(0).toLowerCase() + text.slice(1) : text;
}

// --- VII. Prospective benefit ------------------------------------------------------------

export function prospectiveBenefitBlocks(input: DraftInput): DraftBlock[] {
  const field = input.profile.field;
  const statement = input.inputs.benefit_statement?.trim();
  const statementEvidence = input.inputs.benefit_evidence?.trim();
  const niw = input.inputs.niw_approval?.trim();

  if (statement && !statementEvidence) {
    warn(input, "Attach a source supporting why your field matters, so the statement can cite an exhibit.", false);
  }

  const blocks: DraftBlock[] = [
    {
      kind: "paragraph",
      runs: [
        t(`As discussed above, I seek to continue my work in the field of ${field}.`),
        // The citation goes before the statement's closing period: "… food security [Exhibit 9]."
        ...(statement
          ? [
              t(` ${statement.replace(/\.\s*$/, "")}`),
              ...(statementEvidence ? cite([statementEvidence]) : []),
              t(/[.!?]\s*$/.test(statement) && !/\.\s*$/.test(statement) ? "" : "."),
            ]
          : []),
        t(` My proven expertise in the area of ${field} will substantially benefit prospectively the United States.`),
      ],
    },
  ];
  const benefit = argumentFor(input, "benefit");

  if (benefit) {
    blocks.push({ kind: "paragraph", runs: [t(benefit)] });
  }

  if (niw) {
    blocks.push(
      { kind: "paragraph", runs: [t("USCIS has already approved my National Interest Waiver (NIW) petition"), ...cite([niw]), t(".")] },
      {
        kind: "paragraph",
        aside: uscisLogo(input),
        runs: [
          t("USCIS Policy Manual reads, "),
          ...standard("uscis_pm_niw", "niw_prongs"),
          ...refCite(input, "uscis_pm_niw", "the USCIS Policy Manual excerpt on national interest waivers"),
          t("."),
        ],
      },
      {
        kind: "paragraph",
        runs: [
          t(
            "Given that USCIS has approved my NIW petition, it confirms that I have met all three prongs of the Dhanasar standard. Therefore, with my proposed endeavor demonstrating both substantial merit and national importance, my entry into the United States will significantly benefit the country.",
          ),
        ],
      },
    );
  }

  return blocks;
}

