import type {
  DraftBlock,
  EvidenceItem,
  RenderFigure,
  SectionDraft,
  TextRun,
} from "@/lib/types";
import type { ApplicantProfile } from "@/lib/drafting/context";
import {
  SECTION_GROUPS,
  claimKeyOf,
  getCriterion,
  listCriteria,
} from "@/lib/criteria/registry";
import type { CriterionDefinition } from "@/lib/criteria/schema";
import {
  exhibitMapFromCitations,
  resolveRuns,
  type ExhibitMap,
  type ResolvedExhibit,
} from "@/lib/exhibits/engine";
import {
  claimedRegulatory,
  isIncluded,
  ordinalWord,
  readClaims,
  type ClaimState,
} from "@/lib/records/claims";
import { resolveApplicantRecord, type ApplicantRecord } from "@/lib/records/profile";
import {
  NEEDS_INPUT,
  buildAcknowledgements,
  buildConclusion,
  buildCoverLetter,
  footerLabel,
  type CoverLetter,
} from "@/lib/drafting/templates/front";
import { getStandardQuote, standardEvidenceIds } from "@/lib/references/standard";
import { quoteRuns } from "@/lib/drafting/runs";
import { POLICY_PARAPHRASE, cite } from "@/lib/drafting/templates/part1";
import { subsectionTitles } from "@/lib/drafting/templates/part2";

/**
 * Assemble the petition into one fully resolved, render-ready model:
 * cover letter -> table of contents -> numbered sections (Part 1 / Part 2)
 * -> conclusion -> acknowledgements -> exhibit list.
 *
 * Everything that is a number in the final letter is assigned here, from the
 * document order: section labels ("II", "(II.A)", "(IV.B7)"), table numbers,
 * criterion ordinals ("third criterion") and exhibit numbers. Nothing is
 * stored with a number, so adding or removing content renumbers everything.
 */

export interface AssembledSection {
  /** Criterion key, or the group key for grouped criteria (e.g. IV). */
  criterionKey: string;
  criterionKeys: string[];
  /** Roman numeral, e.g. "IV". */
  label: string;
  title: string;
  basisCitation: string | null;
  part: 1 | 2 | null;
  /** "Part 1 Analysis" when this section opens a part. */
  partHeading: string | null;
  blocks: DraftBlock[];
}

export interface TocEntry {
  label: string;
  title: string;
  level: 1 | 2 | 3;
}

export interface AssembledPetition {
  title: string;
  applicant: ApplicantProfile;
  record: ApplicantRecord;
  generatedAt: string;
  footer: string;
  cover: CoverLetter;
  toc: TocEntry[];
  sections: AssembledSection[];
  conclusion: DraftBlock[];
  acknowledgements: DraftBlock[];
  /** e.g. "Appendix A" with the citing-work excerpts. */
  appendices: { title: string; blocks: DraftBlock[] }[];
  exhibitIndex: ResolvedExhibit[];
  unresolvedCitationCount: number;
  /** Claimed criteria the letter cannot argue yet (a grouped part has no evidence). */
  incompleteClaims?: string[];
  /** "[needs input]" placeholders left anywhere in the letter. */
  needsInputCount: number;
  warnings: { criterionKey: string; message: string; level: string }[];
  /** Uploaded figure screenshots by storage path (filled by the loader). */
  figureImages?: Record<string, FigureImageData>;
  /** Uploaded figures whose image could not be loaded (blocks export). */
  missingFigureCount?: number;
  /** Pages of each exhibit in the exhibit bundle, by evidence id (filled at export). */
  exhibitPages?: Record<string, PageRange>;
  /** Exhibits that cannot go into the bundle (no PDF, unreadable); blocks export. */
  exhibitProblems?: string[];
  /** Names set in italics in running text (journal titles), as in the reference. */
  italicTerms?: string[];
}

/**
 * Italicize known names (journal titles) in running text, as the reference
 * does: "I published a paper in *Nature communications*". Text inside
 * quotation marks is left as quoted, and references (exhibits, tables) are
 * never touched.
 */
export function italicizeTerms(runs: TextRun[], terms: string[] | undefined): TextRun[] {
  const list = [...new Set((terms ?? []).map((term) => term.trim()).filter((term) => term.length >= 3))].sort(
    (a, b) => b.length - a.length,
  );

  if (list.length === 0) {
    return runs;
  }

  const escaped = list.map((term) => term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  const pattern = new RegExp(`(?<![\\p{L}\\p{N}])(${escaped.join("|")})(?![\\p{L}\\p{N}])`, "gu");
  const out: TextRun[] = [];
  let inQuote = false;

  for (const run of runs) {
    if (run.exhibitRef || run.refKind || run.italic || !run.text) {
      out.push(run);
      inQuote = updateQuoteState(run.text, inQuote);
      continue;
    }

    // Split the run at quotation marks so quoted spans stay as they are.
    const pieces = run.text.split(/([\u201c\u201d"])/);

    for (const piece of pieces) {
      if (piece === "\u201c" || (piece === '"' && !inQuote)) {
        inQuote = true;
        out.push({ ...run, text: piece });
        continue;
      }

      if (piece === "\u201d" || (piece === '"' && inQuote)) {
        inQuote = false;
        out.push({ ...run, text: piece });
        continue;
      }

      if (inQuote || !piece) {
        if (piece) {
          out.push({ ...run, text: piece });
        }
        continue;
      }

      let cursor = 0;

      for (const match of piece.matchAll(pattern)) {
        const start = match.index ?? 0;

        if (start > cursor) {
          out.push({ ...run, text: piece.slice(cursor, start) });
        }

        out.push({ ...run, text: match[0], italic: true });
        cursor = start + match[0].length;
      }

      if (cursor < piece.length) {
        out.push({ ...run, text: piece.slice(cursor) });
      }
    }
  }

  return out;
}

function updateQuoteState(text: string, inQuote: boolean): boolean {
  let state = inQuote;

  for (const char of text) {
    if (char === "\u201c") {
      state = true;
    } else if (char === "\u201d") {
      state = false;
    }
  }

  return state;
}

export interface PageRange {
  start: number;
  end: number;
}

/**
 * The exhibit list as the reference prints it: S.No | Exhibits | Pg.no,
 * where Pg.no is the page range in the exhibit bundle (when known).
 */
export function exhibitListBlock(petition: AssembledPetition): DraftBlock {
  const pages = petition.exhibitPages;

  return {
    kind: "table",
    table: {
      headers: pages ? ["S.No", "Exhibits", "Pg.no"] : ["S.No", "Exhibits"],
      rows: petition.exhibitIndex.map((exhibit) => [
        [{ text: `${exhibit.number}.` }],
        [{ text: exhibit.title }],
        ...(pages ? [[{ text: formatPageRange(pages[exhibit.evidenceItemId]) }]] : []),
      ]),
    },
  };
}

/** "7" or "3-8"; "—" when the page is not known yet. */
export function formatPageRange(range: PageRange | undefined): string {
  if (!range) {
    return "—";
  }

  return range.start === range.end ? String(range.start) : `${range.start}-${range.end}`;
}

export interface FigureImageData {
  bytes: Uint8Array;
  mime: "image/png" | "image/jpeg";
  width: number;
  height: number;
}

/** Every uploaded image the letter shows: figure screenshots and logos beside paragraphs. */
export function listImagePaths(petition: AssembledPetition): { storagePath: string; label: string }[] {
  const all = [
    ...petition.cover.body,
    ...petition.sections.flatMap((section) => section.blocks),
    ...petition.conclusion,
    ...petition.acknowledgements,
    ...petition.appendices.flatMap((appendix) => appendix.blocks),
  ];

  return all.flatMap((block) =>
    block.kind === "figure" && block.figure.image
      ? [{ storagePath: block.figure.image.storagePath, label: `the figure “${block.figure.caption}”` }]
      : block.kind === "paragraph" && block.aside
        ? [{ storagePath: block.aside.storagePath, label: "a logo" }]
        : [],
  );
}

/** Every figure block in the letter, in document order. */
export function listFigures(petition: AssembledPetition): RenderFigure[] {
  const all = [
    ...petition.cover.body,
    ...petition.sections.flatMap((section) => section.blocks),
    ...petition.conclusion,
    ...petition.acknowledgements,
    ...petition.appendices.flatMap((appendix) => appendix.blocks),
  ];

  return all.flatMap((block) => (block.kind === "figure" ? [block.figure] : []));
}

export interface AssembleInput {
  title: string;
  applicant: ApplicantProfile;
  drafts: SectionDraft[];
  evidence: EvidenceItem[];
  /** criterion_inputs by key; supplies the shared record and the claims. */
  inputs?: Record<string, Record<string, string>>;
  /** Number of manuscript reviews (the conclusion mentions them when > 0). */
  reviewCount?: number;
  /** Appendix blocks keyed by the claim they belong to. */
  appendices?: { title: string; claimKey: string; blocks: DraftBlock[] }[];
}

const ROMAN = ["I", "II", "III", "IV", "V", "VI", "VII", "VIII", "IX", "X", "XI", "XII"];
const LETTERS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";

interface Unit {
  key: string;
  criteria: CriterionDefinition[];
  part: 1 | 2 | null;
}

/** "8 C.F.R. § 204.5(h)(3)(iv)" -> "8 CFR §204.5(h)(3)(iv)" (closing style). */
export function shortCitation(citation: string): string {
  return citation.replace("C.F.R.", "CFR").replace(/§\s+/, "§").replace(/\s+(?=\()/g, "");
}

function sectionTitle(criterion: CriterionDefinition): string {
  return criterion.petitionTitle ?? criterion.titleKey;
}

/** Group consecutive criteria that share a group into one section unit. */
function buildUnits(included: CriterionDefinition[]): Unit[] {
  const units: Unit[] = [];

  for (const criterion of included) {
    const last = units[units.length - 1];

    if (criterion.group && last && last.key === criterion.group) {
      last.criteria.push(criterion);
      continue;
    }

    units.push({
      key: criterion.group ?? criterion.key,
      criteria: [criterion],
      part: criterion.part ?? null,
    });
  }

  return units;
}

/** Number the headings inside a section: (II.A), (II.A1) / grouped (IV.A1). */
function numberHeadings(
  blocks: DraftBlock[],
  prefix: string,
  grouped: boolean,
  toc: TocEntry[],
): DraftBlock[] {
  let major = 0;
  let minor = 0;

  return blocks.map((block) => {
    if (block.kind !== "heading" || block.numbered === false) {
      return block;
    }

    if (grouped) {
      // Inside IV.A / IV.B: subsections are IV.A1, IV.A2, ...
      if (block.level === 4) {
        return block;
      }

      major += 1;
      const label = `(${prefix}${major})`;
      toc.push({ label, title: block.text, level: 3 });

      return { ...block, level: 3, label };
    }

    if (block.level <= 3) {
      major += 1;
      minor = 0;
      const label = `(${prefix}.${LETTERS[major - 1] ?? major})`;
      toc.push({ label, title: block.text, level: 2 });

      return { ...block, level: 3, label };
    }

    minor += 1;
    const label = `(${prefix}.${LETTERS[major - 1] ?? major}${minor})`;
    toc.push({ label, title: block.text, level: 3 });

    return { ...block, label };
  });
}

interface RefContext {
  exhibits: ExhibitMap;
  tables: Map<string, number>;
  figures: Map<string, number>;
  ordinals: Map<string, string>;
  /** Preview only: label for a table numbered in another section. */
  externalTableLabel?: string;
  /** Preview only: label for a figure numbered in another section. */
  externalFigureLabel?: string;
}

interface ResolveTally {
  unresolved: number;
  needsInput: number;
}

function resolveRunList(runs: TextRun[], ctx: RefContext, tally: ResolveTally): TextRun[] {
  const { runs: exhibitResolved, unresolvedIds } = resolveRuns(runs, ctx.exhibits);
  tally.unresolved += unresolvedIds.length;

  return exhibitResolved.map((run) => {
    if (run.optionalRefs) {
      const labels = [
        ...(run.optionalRefs.tables ?? [])
          .map((id) => ctx.tables.get(id))
          .filter((n): n is number => n !== undefined)
          .map((n) => `Table ${n}`),
        ...(run.optionalRefs.figures ?? [])
          .map((id) => ctx.figures.get(id))
          .filter((n): n is number => n !== undefined)
          .map((n) => `Figure ${n}`),
      ];

      return { text: labels.length > 0 ? ` [${labels.join(", ")}]` : "", bold: run.bold, italic: run.italic, refKind: "table" };
    }

    if (run.figureRef) {
      const number = ctx.figures.get(run.figureRef);

      if (number === undefined && !ctx.externalFigureLabel) {
        tally.unresolved += 1;
      }

      return {
        text: number === undefined ? ctx.externalFigureLabel ?? "Figure ?" : `Figure ${number}`,
        bold: run.bold,
        italic: run.italic,
        refKind: "figure",
      };
    }

    if (run.tableRef) {
      const number = ctx.tables.get(run.tableRef);

      if (run.optionalRef) {
        return { text: number === undefined ? "" : ` [Table ${number}]`, bold: run.bold, italic: run.italic, refKind: "table" };
      }

      if (number === undefined) {
        tally.unresolved += 1;
      }

      return {
        text: number === undefined ? ctx.externalTableLabel ?? "Table ?" : `Table ${number}`,
        bold: run.bold,
        italic: run.italic,
        refKind: "table",
      };
    }

    if (run.ordinalRef) {
      const word = ctx.ordinals.get(run.ordinalRef);

      if (!word) {
        tally.unresolved += 1;
      }

      return { text: word ?? "?", bold: run.bold, italic: run.italic };
    }

    if (run.text.includes(NEEDS_INPUT)) {
      tally.needsInput += 1;
    }

    return run;
  });
}

function resolveBlockList(blocks: DraftBlock[], ctx: RefContext, tally: ResolveTally): DraftBlock[] {
  return blocks.map((block): DraftBlock => {
    switch (block.kind) {
      case "paragraph":
      case "pullquote":
        return { ...block, runs: resolveRunList(block.runs, ctx, tally) };
      case "bullets":
        return { ...block, items: block.items.map((item) => resolveRunList(item, ctx, tally)) };
      case "table": {
        const number = block.table.id ? ctx.tables.get(block.table.id) : undefined;
        const caption =
          number !== undefined
            ? `Table ${number}${block.table.caption ? `: ${block.table.caption}` : ""}`
            : block.table.caption;

        if (caption?.includes(NEEDS_INPUT)) {
          tally.needsInput += 1;
        }

        return {
          ...block,
          table: {
            ...block.table,
            caption,
            rows: block.table.rows.map((row) => row.map((cell) => resolveRunList(cell, ctx, tally))),
          },
        };
      }
      case "figure": {
        const number = ctx.figures.get(block.figure.id);

        return {
          ...block,
          figure: {
            ...block.figure,
            caption: number !== undefined ? `Figure ${number}: ${block.figure.caption}` : block.figure.caption,
          },
        };
      }
      default:
        return block;
    }
  });
}

/** Number every figure, in the order the figures appear. */
function numberFigures(blockLists: DraftBlock[][]): Map<string, number> {
  const figures = new Map<string, number>();

  for (const blocks of blockLists) {
    for (const block of blocks) {
      if (block.kind === "figure" && !figures.has(block.figure.id)) {
        figures.set(block.figure.id, figures.size + 1);
      }
    }
  }

  return figures;
}

/** Number every table with an id, in the order the tables appear. */
function numberTables(blockLists: DraftBlock[][]): Map<string, number> {
  const tables = new Map<string, number>();

  for (const blocks of blockLists) {
    for (const block of blocks) {
      if (block.kind === "table" && block.table.id && !tables.has(block.table.id)) {
        tables.set(block.table.id, tables.size + 1);
      }
    }
  }

  return tables;
}

function ordinalMap(claims: ClaimState, includedClaimKeys: Set<string>): Map<string, string> {
  const ordered = claimedRegulatory(claims).filter((key) => includedClaimKeys.has(key));

  return new Map(ordered.map((key, index) => [key, ordinalWord(index)]));
}

export function assemblePetition(input: AssembleInput): AssembledPetition {
  const inputs = input.inputs ?? {};
  const claims = readClaims(inputs.claims);
  const record = input.applicant.record ?? resolveApplicantRecord(inputs, {
    fullName: input.applicant.fullName,
    field: input.applicant.field,
  });
  const draftByKey = new Map(input.drafts.map((draft) => [draft.criterionKey, draft]));
  const warnings: AssembledPetition["warnings"] = [];

  const included = listCriteria().filter((criterion) => {
    const draft = draftByKey.get(criterion.key);

    return isIncluded(criterion, claims) && draft !== undefined && draft.blocks.length > 0;
  });

  for (const criterion of included) {
    for (const warning of draftByKey.get(criterion.key)!.warnings) {
      // The same reminder (e.g. a shared reference to attach) is listed once.
      if (warnings.some((seen) => seen.message === warning.message)) continue;

      warnings.push({ criterionKey: criterion.key, message: warning.message, level: warning.level });
    }
  }

  const units = buildUnits(included);
  const toc: TocEntry[] = [];
  const rawSections: Omit<AssembledSection, "blocks">[] = [];
  const rawBlocks: DraftBlock[][] = [];
  let partOneSeen = false;
  let partTwoSeen = false;
  // Grouped criteria (IV = original AND of major significance) can only be
  // claimed when every part has evidence; otherwise the claim is withheld.
  const incompleteClaims = new Set<string>();

  units.forEach((unit, index) => {
    const roman = ROMAN[index] ?? String(index + 1);
    const group = unit.criteria[0]!.group ? SECTION_GROUPS[unit.criteria[0]!.group!] : undefined;
    let partHeading: string | null = null;

    if (unit.part === 1 && !partOneSeen) {
      partOneSeen = true;
      partHeading = "Part 1 Analysis";
    }

    if (unit.part === 2 && !partTwoSeen) {
      partTwoSeen = true;
      partHeading = "Part 2 Analysis";
    }

    if (partHeading) {
      toc.push({ label: "", title: partHeading, level: 1 });
    }

    const first = unit.criteria[0]!;
    const title = group ? group.petitionTitle : sectionTitle(first);
    const citation = group
      ? group.citation
      : first.basis.kind === "regulatory"
        ? first.basis.citation
        : null;

    toc.push({ label: `(${roman})`, title: citation ? `${title} [${citation}]` : title, level: 1 });

    let blocks: DraftBlock[];
    const part2Intro: DraftBlock[] = [];

    if (partHeading === "Part 2 Analysis") {
      const quote = getStandardQuote("uscis_pm_framework", "final_merits")!;
      const ids = standardEvidenceIds(input.evidence, "uscis_pm_framework");

      part2Intro.push({
        kind: "paragraph",
        runs: [
          { text: "Having addressed the regulatory criteria, I now turn to the second step of the review, the final merits determination. " },
          ...(ids.length > 0
            ? [{ text: "The USCIS Policy Manual explains: " }, ...quoteRuns(quote.text, quote.emphasis), ...cite(ids.slice(0, 1)), { text: "." }]
            : [{ text: POLICY_PARAPHRASE.final_merits! }]),
          { text: " The sections below show that I have sustained national and international acclaim and that I am among that small percentage at the very top of my field." },
        ],
      });
    }

    if (group) {
      blocks = [{ kind: "paragraph", runs: [{ text: group.intro }] }];
      // Letters are fixed by the group's definition (IV.A = original,
      // IV.B = major significance), matching the section's own intro.
      const members = listCriteria().filter((entry) => entry.group === first.group);
      unit.criteria.forEach((criterion) => {
        const childIndex = members.findIndex((entry) => entry.key === criterion.key);
        const letter = LETTERS[childIndex] ?? String(childIndex + 1);
        const label = `(${roman}.${letter})`;
        const subtitle = criterion.groupSubtitle ?? sectionTitle(criterion);
        toc.push({ label, title: subtitle, level: 2 });
        blocks.push({ kind: "heading", level: 3, text: subtitle, label });
        blocks.push(
          ...numberHeadings(draftByKey.get(criterion.key)!.blocks, `${roman}.${letter}`, true, toc),
        );
      });

      // Close the section by tying every part back to its standard.
      if (unit.criteria.length > 1) {
        const parts = unit.criteria.map((criterion) => {
          const titles = subsectionTitles(draftByKey.get(criterion.key)!.blocks);
          const subtitle = (criterion.groupSubtitle ?? sectionTitle(criterion)).toLowerCase();

          return `${subtitle} (${titles.length === 1 ? "one line of evidence" : `${titles.length} lines of evidence`})`;
        });
        blocks.push({
          kind: "paragraph",
          runs: [
            {
              text: `In summary, the evidence above shows ${parts.join(" and ")}. Each line of evidence is documented by the exhibits cited, and together they establish both elements this criterion requires.`,
            },
          ],
        });
      }
    } else {
      blocks = numberHeadings(draftByKey.get(first.key)!.blocks, roman, false, toc);
    }

    blocks.unshift(...part2Intro);

    // Regulatory sections end by claiming the criterion, numbered among the
    // claimed criteria: "... I have met the second criterion."
    if (group) {
      const members = listCriteria().filter((entry) => entry.group === first.group);
      const missing = members.filter((entry) => !unit.criteria.some((criterion) => criterion.key === entry.key));

      if (missing.length > 0) {
        incompleteClaims.add(claimKeyOf(first));
        const names = missing.map((entry) => entry.groupSubtitle ?? sectionTitle(entry)).join(" and ");
        warnings.push({
          criterionKey: first.key,
          level: "critical",
          message: `This criterion needs both parts, but “${names}” has no evidence yet, so the letter cannot claim it. Add evidence there (e.g. citation metrics, news coverage or papers that build on yours), or untick the criterion on the petition page.`,
        });
      }
    }

    if (unit.part === 1 && citation && !incompleteClaims.has(claimKeyOf(first))) {
      blocks.push({
        kind: "paragraph",
        // As in the reference: the claim in bold, with the "approved" icon.
        runs: [
          { text: `Therefore, I conclude, in accordance with ${shortCitation(citation)}, ` },
          { text: "I have met the ", bold: true },
          { text: "", ordinalRef: claimKeyOf(first), bold: true },
          { text: " criterion", bold: true },
          { text: "." },
        ],
        icon: "approved",
      });
    }

    rawSections.push({
      criterionKey: unit.key,
      criterionKeys: unit.criteria.map((criterion) => criterion.key),
      label: roman,
      title,
      basisCitation: citation,
      part: unit.part,
      partHeading,
    });
    rawBlocks.push(blocks);
  });

  // Part 2 ends with the overall conclusion of the final merits analysis.
  const lastMerits = rawSections.map((section) => section.part === 2 && section.criterionKey !== "prospective_benefit").lastIndexOf(true);

  if (lastMerits >= 0) {
    rawBlocks[lastMerits]!.push({
      kind: "paragraph",
      runs: [
        {
          text: "Taken together, under the “preponderance of the evidence standard” the evidence supports a finding that I meet the statutory and regulatory definition of an “alien of extraordinary ability.”",
        },
      ],
    });
  }

  const includedClaimKeys = new Set(
    included.map((criterion) => claimKeyOf(criterion)).filter((key) => !incompleteClaims.has(key)),
  );
  const regulatoryKeys = claimedRegulatory(claims).filter((key) => includedClaimKeys.has(key));
  const regulatoryBullets = regulatoryKeys.map((key) => {
    const group = SECTION_GROUPS[key];

    return group ? group.coverBullet : getCriterion(key)?.coverBullet ?? key;
  });
  const finalMeritsBullets = included
    .filter((criterion) => criterion.part === 2)
    .map((criterion) => criterion.coverBullet ?? sectionTitle(criterion));
  const includedKeys = new Set(included.map((criterion) => criterion.key));

  const coverRaw = buildCoverLetter({
    record,
    regulatoryBullets,
    finalMeritsBullets,
    includesContinuedWork: includedKeys.has("continued_work"),
    includesBenefit: includedKeys.has("prospective_benefit"),
  });
  const conclusionRaw = buildConclusion({
    record,
    regulatoryBullets,
    includesSustainedAcclaim: includedKeys.has("sustained_acclaim"),
    hasManuscriptReviews: (input.reviewCount ?? 0) > 0,
  });
  const acknowledgementsRaw = buildAcknowledgements(record);

  const appendicesRaw = (input.appendices ?? []).filter(
    (appendix) => appendix.blocks.length > 0 && includedClaimKeys.has(appendix.claimKey),
  );
  // Exhibits are numbered in order of first citation, cover letter first.
  const exhibits = exhibitMapFromCitations(
    [coverRaw.body, ...rawBlocks, conclusionRaw, acknowledgementsRaw, ...appendicesRaw.map((appendix) => appendix.blocks)],
    input.evidence,
  );
  const ctx: RefContext = {
    exhibits,
    tables: numberTables(rawBlocks),
    figures: numberFigures(rawBlocks),
    ordinals: ordinalMap(claims, includedClaimKeys),
  };
  const tally: ResolveTally = { unresolved: 0, needsInput: 0 };

  const cover: CoverLetter = {
    ...coverRaw,
    body: resolveBlockList(coverRaw.body, ctx, tally),
  };
  tally.needsInput += [...coverRaw.letterhead, ...coverRaw.addressee, ...coverRaw.reference.map((r) => r.value)]
    .filter((line) => line.includes(NEEDS_INPUT)).length;

  const sections: AssembledSection[] = rawSections.map((section, index) => ({
    ...section,
    blocks: resolveBlockList(rawBlocks[index]!, ctx, tally),
  }));

  const appendices = appendicesRaw.map((appendix) => ({
    title: appendix.title,
    blocks: resolveBlockList(appendix.blocks, ctx, tally),
  }));

  toc.push(
    { label: "", title: "Conclusion", level: 1 },
    { label: "", title: "Acknowledgements", level: 1 },
    ...appendices.map((appendix) => ({ label: "", title: appendix.title, level: 1 as const })),
    { label: "", title: "Exhibits", level: 1 },
  );

  return {
    title: input.title,
    applicant: input.applicant,
    record,
    generatedAt: new Date().toISOString(),
    footer: footerLabel(record.fullName || input.applicant.fullName),
    cover,
    toc,
    sections,
    conclusion: resolveBlockList(conclusionRaw, ctx, tally),
    acknowledgements: resolveBlockList(acknowledgementsRaw, ctx, tally),
    appendices,
    exhibitIndex: exhibits.ordered,
    unresolvedCitationCount: tally.unresolved,
    needsInputCount: tally.needsInput,
    incompleteClaims: [...incompleteClaims],
    warnings,
  };
}

/**
 * Resolve one draft for the live preview: exhibits, table numbers (local to
 * the draft) and ordinals, with the same rules as the full assembly. Pass the
 * whole letter's exhibit numbering (`letterExhibits`) so the preview shows the
 * numbers the filed letter will use; otherwise exhibits are numbered by first
 * citation within this draft.
 */
export function resolveForPreview(
  blocks: DraftBlock[],
  evidence: EvidenceItem[],
  inputs?: Record<string, Record<string, string>>,
  letterExhibits?: ExhibitMap,
): DraftBlock[] {
  const claims = readClaims(inputs?.claims);
  const ctx: RefContext = {
    exhibits: letterExhibits ? withLocalExhibits(letterExhibits, blocks, evidence) : exhibitMapFromCitations([blocks], evidence),
    tables: numberTables([blocks]),
    figures: numberFigures([blocks]),
    ordinals: ordinalMap(claims, new Set(claimedRegulatory(claims))),
    externalTableLabel: "Table (numbered in the full petition)",
    externalFigureLabel: "Figure (numbered in the full petition)",
  };

  return resolveBlockList(blocks, ctx, { unresolved: 0, needsInput: 0 });
}

/**
 * The letter's numbering, plus any exhibit this draft cites that the letter
 * does not (e.g. a section not claimed yet), numbered after the letter's.
 */
function withLocalExhibits(letter: ExhibitMap, blocks: DraftBlock[], evidence: EvidenceItem[]): ExhibitMap {
  const extra = exhibitMapFromCitations([blocks], evidence).ordered.filter((exhibit) => !letter.byId.has(exhibit.evidenceItemId));

  if (extra.length === 0) {
    return letter;
  }

  const ordered = [
    ...letter.ordered,
    ...extra.map((exhibit, index) => ({ ...exhibit, number: letter.ordered.length + index + 1 })),
  ];

  return { ordered, byId: new Map(ordered.map((exhibit) => [exhibit.evidenceItemId, exhibit])) };
}

/** Whether a draft can be exported at all (open items are listed, not blocking). */
export function canExportDraft(petition: AssembledPetition): boolean {
  return petition.sections.length > 0;
}

/** Whether the assembled petition is complete and ready to file. */
export function canExport(petition: AssembledPetition): boolean {
  return (
    petition.unresolvedCitationCount === 0 &&
    petition.needsInputCount === 0 &&
    (petition.incompleteClaims?.length ?? 0) === 0 &&
    (petition.missingFigureCount ?? 0) === 0 &&
    (petition.exhibitProblems?.length ?? 0) === 0 &&
    petition.sections.length > 0
  );
}

export { getCriterion };
