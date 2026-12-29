import type { DraftBlock, DraftWarning, EvidenceRow, TextRun } from "@/lib/types";
import {
  collaboratorRows,
  formatPercent,
  fundingCountries,
  grantRows,
  needsInput,
  publicationIndex,
  rankingNumbers,
  uniqueJournals,
  uniqueUsInstitutionRows,
  usCollaboratorRows,
  type PublicationRef,
} from "@/lib/pipeline/views";
import { oxfordList } from "@/lib/pipeline/text";
import { institutionKey } from "@/lib/pipeline/affiliation";
import type { DraftInput } from "./context";
import { exhibit, t } from "./runs";
import { AUTHORSHIP_CLAUSE, POLICY_MANUAL_URL } from "@/lib/validation/approved-quotes";
import { standardReferenceTag } from "@/lib/references/standard";

/**
 * Grounded builders for the publication tables (Table 1 ... 1-4) and the
 * fixed petition paragraphs that cite them. Every number and name comes from
 * stored rows; blank (unconfirmed) cells are shown as "[needs input]" and
 * raise a caution, never filled with a guess.
 */

export const NEEDS_INPUT_TEXT = "[needs input]";

/** Evidence tag for the USCIS Policy Manual excerpt (Vol. 6, Part F, Ch. 2). */
/** Legacy tag (before the reference library); still honoured. */
export const POLICY_MANUAL_TAG = "original_contributions:policy_manual";
/** The Policy Manual excerpt is the standard reference "uscis_pm_criterion5". */
export const POLICY_MANUAL_REF_TAG = standardReferenceTag("uscis_pm_criterion5");

function isPolicyManual(keys: string[]): boolean {
  return keys.includes(POLICY_MANUAL_REF_TAG) || keys.includes(POLICY_MANUAL_TAG);
}
export { AUTHORSHIP_CLAUSE, POLICY_MANUAL_URL };

function rows(input: DraftInput, tableKey: string): EvidenceRow[] {
  return input.rowsByTable[tableKey] ?? [];
}

function pubs(input: DraftInput): Map<string, PublicationRef> {
  return publicationIndex(rows(input, "publications"));
}

function cell(value: string | undefined): TextRun[] {
  const text = value?.trim();

  return [t(text ? text : NEEDS_INPUT_TEXT)];
}

/** The PMID column holds just the number (the header says "PMID"). */
function pmidCell(pmid: string): TextRun[] {
  return [t(pmid || "—")];
}

function plural(count: number, singular: string, pluralForm = `${singular}s`): string {
  return `${count} ${count === 1 ? singular : pluralForm}`;
}

// --- Table 1 / 1-1 ------------------------------------------------------------

export function publicationBlocks(
  input: DraftInput,
  options: { caption: string; withJournals: boolean; tableId?: string; heading?: string },
): DraftBlock[] {
  const index = pubs(input);
  const ordered = [...index.values()];

  if (ordered.length === 0) {
    return [];
  }

  const blocks: DraftBlock[] = [
    {
      kind: "heading",
      level: 3,
      text: options.heading ?? "Evidence of my authorship of original articles in scientific journals",
    },
    {
      kind: "table",
      table: {
        id: options.tableId,
        caption: options.caption,
        headers: ["Pub No.", "PMID", "Year", "Journal", "Title", "Evidence"],
        rows: ordered.map((pub) => [
          [t(`${pub.number}`)],
          pmidCell(pub.pmid),
          [t(pub.year)],
          [t(pub.journal)],
          [t(pub.title)],
          [exhibit(pub.evidenceItemIds)],
        ]),
      },
    },
  ];

  if (!options.withJournals) {
    return blocks;
  }

  // The unique journals are counted for the sentence below; the list itself
  // is internal (the reference petition has no such table).
  const journals = uniqueJournals(rows(input, "publications"));

  blocks.push({
    kind: "paragraph",
    runs: [
      { text: "", tableRef: options.tableId ?? "publications" },
      t(
        ` summarizes the evidence of my authorship of scholarly articles in scientific journals. I have published ${plural(
          ordered.length,
          "original scientific article",
        )} in ${plural(journals.length, "journal")}. Therefore, I satisfy the clause, “${AUTHORSHIP_CLAUSE}”.`,
      ),
    ],
  });

  return blocks;
}

// --- Tables 1-2, 1-2-1, 1-2-1-1 -----------------------------------------------

function authorTable(caption: string, list: EvidenceRow[], index: Map<string, PublicationRef>): DraftBlock {
  return {
    kind: "table",
    table: {
      caption,
      headers: ["Pub No.", "PMID", "Authors", "Affiliation", "Country"],
      rows: list.map((row) => {
        const pub = index.get(row.values.pub_row_id ?? "")!;

        return [
          [t(`${pub.number}`)],
          pmidCell(pub.pmid),
          cell(row.values.author),
          cell(row.values.affiliation),
          cell(row.values.country),
        ];
      }),
    },
  };
}

/**
 * The U.S.-collaboration sentence of section I.B (reference wording). Each
 * institution cites the exhibits of the papers co-authored with researchers
 * there. Returns null when no U.S. institution is confirmed yet.
 */
export function collaborationRuns(input: DraftInput): TextRun[] | null {
  const index = pubs(input);
  const authors = rows(input, "publication_authors");
  const unique = uniqueUsInstitutionRows(authors, index);

  if (unique.length === 0) {
    return null;
  }

  const us = usCollaboratorRows(authors, index);
  const runs: TextRun[] = [
    t(
      "My commitment to continue my research in the United States is evident from the establishment of strong collaborations with researchers from many research institutes across the United States. For example, I have established a strong collaboration with researchers from ",
    ),
  ];

  unique.forEach((row, position) => {
    const key = institutionKey(row.values.affiliation ?? "");
    const cited = [
      ...new Set(
        us
          .filter((entry) => institutionKey(entry.values.affiliation ?? "") === key)
          .flatMap((entry) => index.get(entry.values.pub_row_id ?? "")?.evidenceItemIds ?? []),
      ),
    ];

    if (position > 0) {
      runs.push(t(", "));
    }

    runs.push(t(row.values.affiliation!.trim()));

    if (cited.length > 0) {
      runs.push(t(" ["), exhibit(cited), t("]"));
    }
  });

  runs.push(t(", to name a few."));

  return runs;
}

/**
 * Working view of Tables 1-2 / 1-2-1 / 1-2-1-1 for the collaborator task.
 * These tables are the user's record; the petition prints only the
 * collaboration sentence (section I.B).
 */
export function collaborationBlocks(input: DraftInput): DraftBlock[] {
  const index = pubs(input);
  const authors = rows(input, "publication_authors");
  const all = collaboratorRows(authors, index);

  if (all.length === 0) {
    return [];
  }

  const us = usCollaboratorRows(authors, index);
  const blocks: DraftBlock[] = [
    authorTable("Working table 1-2: Affiliation of all collaborators", all, index),
  ];

  if (us.length > 0) {
    blocks.push(
      authorTable("Working table 1-2-1: Affiliations of collaborators in the USA", us, index),
      authorTable(
        "Working table 1-2-1-1: Unique U.S. institutions among my collaborators",
        uniqueUsInstitutionRows(authors, index),
        index,
      ),
    );
  }

  const sentence = collaborationRuns(input);

  if (sentence) {
    blocks.push({ kind: "paragraph", runs: sentence });
  }

  return blocks;
}

// --- Table 1-3 ------------------------------------------------------------------

/**
 * Funded-research subsection (your Table 1-3 paragraph). The grants table is
 * a working table: shown in the task view, not printed in the petition.
 */
export function fundingBlocks(
  input: DraftInput,
  options: { workingTable: boolean } = { workingTable: false },
): DraftBlock[] {
  const index = pubs(input);
  const list = grantRows(rows(input, "publication_grants"), index);

  if (list.length === 0) {
    return [];
  }

  const blocks: DraftBlock[] = [
    {
      kind: "heading",
      level: 3,
      text: `My research projects are funded by ${funderKindPhrase(list.map((row) => row.values.agency ?? ""), true)}`,
    },
    {
      kind: "table",
      table: {
        caption: "Working table 1-3: List of funding agencies that funded my research projects",
        headers: ["Pub No.", "PMID", "Grant No.", "Grant / Funding Agency", "Country"],
        rows: list.map((row) => {
          const pub = index.get(row.values.pub_row_id ?? "")!;

          return [
            [t(`${pub.number}`)],
            pmidCell(pub.pmid),
            [t(row.values.grant_no?.trim() || "—")],
            cell(row.values.agency),
            cell(row.values.country),
          ];
        }),
      },
    },
  ];

  if (!options.workingTable) {
    blocks.splice(1, 1);
  }

  const countries = fundingCountries(rows(input, "publication_grants"), index);
  const agencies = new Set(
    list.map((row) => row.values.agency?.trim().toLowerCase()).filter(Boolean),
  );

  if (countries.length === 0) {
    return blocks;
  }

  const manual = input.evidence
    .filter((item) => item.deletedAt === null && isPolicyManual(item.criterionKeys))
    .sort((a, b) => a.orderIndex - b.orderIndex)
    .map((item) => item.id);
  const multipleAgencies = agencies.size > 1;
  const multipleCountries = countries.length > 1;
  const where = `${multipleCountries ? "across" : "in"} ${oxfordList(countries.map(withArticle))}`;
  const funders = funderKindPhrase(list.map((row) => row.values.agency ?? ""), false, multipleAgencies);
  const verb = multipleAgencies ? "have" : "has";
  // "global" is only accurate when funders span more than one country.
  const relevance = multipleCountries ? "the global relevance" : "the relevance";

  blocks.push({
    kind: "paragraph",
    runs: [
      t("The USCIS Policy Manual reads, “Evidence that the person’s work was "),
      t("funded", { bold: true }),
      t(" "),
      t("[emphasis added]", { italic: true }),
      t(", patented, or "),
      t("published", { bold: true }),
      t(" "),
      t("[emphasis added]", { italic: true }),
      t(", while potentially demonstrating the work’s "),
      t("originality", { bold: true }),
      t(" "),
      t("[emphasis added]", { italic: true }),
      t(
        ", will not necessarily establish, on its own, that the work is of major significance to the field.” [",
      ),
      ...(manual.length > 0 ? [exhibit(manual)] : [t("Exhibit ")]),
      t(
        `]. My research projects are funded by ${funders} ${where}. The USCIS Policy Manual recognizes that evidence that work was funded may potentially demonstrate its originality. The fact that ${funders} ${where} ${verb} supported my work highlights not only ${relevance} of my research but also affirms the originality and impact of my scientific contributions.`,
      ),
    ],
  });

  return blocks;
}

const GOVERNMENT = /\b(NIH|NSF|NIAID|NIGMS|NCI|NHLBI|National Institutes? of|National Science Foundation|National Research Foundation|Department of|Ministry|Ministerio|Government|Federal|Agency|Agence|Council|Research Councils?|Deutsche Forschungsgemeinschaft|DFG|European Research Council|ERC|European Commission|Horizon|ICMR|CSIR|DBT|DST|Indian Council|Japan Society for the Promotion|JSPS|AMED|NSFC|National Natural Science Foundation|Veterans Affairs|CDC|Centers for Disease Control|DARPA|DoD|Army|Navy|Air Force)\b/i;
const FOUNDATION = /\b(Trust|Foundation|Fund|Charity|Charitable|Society|Association|Howard Hughes|Gates|Wellcome)\b/i;

export type FunderKind = "government" | "foundation" | "unknown";

/** Government agency, private foundation/charity, or unknown (pure, tested). */
export function funderKind(agency: string): FunderKind {
  if (GOVERNMENT.test(agency) && !/\bWellcome\b/i.test(agency)) return "government";
  if (FOUNDATION.test(agency)) return "foundation";

  return "unknown";
}

/** "government agencies", "government agencies and research foundations", … (heading or running text). */
export function funderKindPhrase(agencies: string[], heading: boolean, multiple = true): string {
  const kinds = new Set(agencies.filter((agency) => agency.trim()).map(funderKind));
  const many = heading || multiple;

  if (kinds.size === 1 && kinds.has("government")) return heading ? "government agencies" : many ? "multiple government agencies" : "a government agency";
  if (kinds.size === 1 && kinds.has("foundation")) return heading ? "research foundations" : many ? "multiple research foundations" : "a research foundation";
  if (kinds.has("government") && kinds.has("foundation") && !kinds.has("unknown")) return heading ? "government agencies and research foundations" : "government agencies and research foundations";

  return heading ? "research funding agencies" : many ? "multiple research funding agencies" : "a research funding agency";
}

/** Country names that take "the" in running text ("the USA", "the UK"). */
const NEEDS_ARTICLE = new Set([
  "USA",
  "UK",
  "Netherlands",
  "United Arab Emirates",
  "Philippines",
  "Czech Republic",
  "Dominican Republic",
  "Central African Republic",
  "Bahamas",
  "Gambia",
  "Republic of the Congo",
  "Maldives",
  "Seychelles",
]);

function withArticle(country: string): string {
  return NEEDS_ARTICLE.has(country) ? `the ${country}` : country;
}

// --- Warnings -----------------------------------------------------------------------

export type PipelineTable = "publication_authors" | "publication_grants" | "journal_rankings" | "policy_manual";

export function pipelineWarnings(input: DraftInput, tables: PipelineTable[]): DraftWarning[] {
  const warnings: DraftWarning[] = [];
  const index = pubs(input);

  // Collaborator affiliations are internal (completed from PubMed, OpenAlex
  // and Europe PMC): authors still without one are left out of the
  // collaboration count rather than handed to the user to fill in.

  if (tables.includes("publication_grants")) {
    const blank = grantRows(rows(input, "publication_grants"), index).filter(
      (row) => needsInput(row).length > 0,
    ).length;

    if (blank > 0) {
      warnings.push({
        level: "caution",
        code: "needs_input",
        message: `${plural(blank, "funding row")} in Table 1-3 still ${blank === 1 ? "needs" : "need"} an agency or country.`,
      });
    }

    if (grantRows(rows(input, "publication_grants"), index).some((row) => funderKind(row.values.agency ?? "") === "unknown")) {
      warnings.push({
        level: "caution",
        message:
          "Some funders in Table 1-3 could not be recognized as a government agency or a foundation, so the funding paragraph calls them research funding agencies. Check the wording.",
      });
    }
  }

  if (tables.includes("policy_manual") && grantRows(rows(input, "publication_grants"), index).length > 0) {
    const attached = input.evidence.some(
      (item) => item.deletedAt === null && isPolicyManual(item.criterionKeys),
    );

    if (!attached) {
      warnings.push({
        level: "caution",
        code: "needs_input",
        message: `Attach the USCIS Policy Manual excerpt (${POLICY_MANUAL_URL}) in Your record → Reference library so the "[Exhibit ]" citation in the funding paragraph can be numbered.`,
      });
    }
  }

  if (tables.includes("journal_rankings")) {
    const journals = uniqueJournals(rows(input, "publications"));
    const byKey = new Map(
      rows(input, "journal_rankings").map((row) => [row.values.journal_key ?? "", row]),
    );
    const incomplete = journals.filter((journal) => {
      const row = byKey.get(journal.key);

      return (
        !row ||
        !rankingNumbers(row) ||
        !row.values.category ||
        !row.values.year ||
        row.evidenceItemIds.length === 0
      );
    }).length;

    if (incomplete > 0 && byKey.size > 0) {
      warnings.push({
        level: "caution",
        code: "needs_input",
        message: `${plural(incomplete, "journal")} still ${incomplete === 1 ? "needs" : "need"} a Scimago ranking with the printed ranking page attached.`,
      });
    }
  }

  return warnings;
}
