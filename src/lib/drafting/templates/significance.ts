import { authorRole, authorRoleAdjective } from "@/lib/pipeline/author-role";
import type { DraftBlock, EvidenceRow, TextRun } from "@/lib/types";
import type { DraftInput } from "../context";
import { policyLeadIn } from "./part1";
import { argumentFor } from "../argument/slots";
import { exhibit, quoteRuns, t } from "../runs";
import { NEEDS_INPUT_TEXT } from "../publications";
import { normalizeJournalName } from "@/lib/research/journals";
import { publicationIndex, type PublicationRef } from "@/lib/pipeline/views";
import { normalizeText, oxfordList } from "@/lib/pipeline/text";
import { parseEmphasis, withoutScareQuotes } from "@/lib/quotes/match";
import { verificationKey } from "@/lib/quotes/fields";
import { getStandardQuote, standardEvidenceIds, standardReferenceTag } from "@/lib/references/standard";
import { numberWord } from "@/lib/records/claims";
import { averageBelow, cite, logoImage, plainName, plural, possessive, pubPhrase, registryQuotes, rows, usable, warn } from "./part1";
import { uploadedFigureBlocks, uploadedFigureIds } from "./figures";
import { nobelTableOrder } from "@/lib/research/nobel-select";

/**
 * IV.B "Major significance of my contributions" (B1-B10), in the reference
 * petition's wording. Numbers are computed from the stored metrics; every
 * comparative claim is printed only when the data supports it.
 */

// --- helpers ------------------------------------------------------------------------

function pubs(input: DraftInput): Map<string, PublicationRef> {
  return publicationIndex(input.rowsByTable.publications ?? []);
}

function num(value: string | undefined): number | null {
  const parsed = Number((value ?? "").trim());

  return (value ?? "").trim() !== "" && Number.isFinite(parsed) ? parsed : null;
}

function quoteOk(row: EvidenceRow, field: string): boolean {
  return Boolean(row.values[field]?.trim()) && usable(row.values[verificationKey(field)]);
}

function rowQuote(row: EvidenceRow, field: string, emphasisField?: string): TextRun[] {
  return quoteRuns(row.values[field]!.trim(), parseEmphasis(emphasisField ? row.values[emphasisField] : ""));
}

/** Cite an evidence input of this criterion (or "[needs input]" + warning). */
function inputCite(input: DraftInput, id: string, what: string): TextRun[] {
  const value = input.inputs[id]?.trim() ?? "";

  if (!value) {
    warn(input, `Attach ${what}.`);
  }

  return cite(value ? [value] : []);
}

/** Exhibit runs for an attached standard reference. */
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

/**
 * "first-author " / "co-first-author " / "senior-author " / "fourth-author " for the
 * petitioner's place on a paper: the role on the publication row (the user
 * may have corrected it) first, else worked out from the PubMed author rows.
 */
export function authorPositionPrefix(input: DraftInput, pubRowId: string): string {
  const pub = (input.rowsByTable.publications ?? []).find((row) => row.id === pubRowId);
  const stated = authorRoleAdjective(pub?.values.author_role, Number(pub?.values.author_position ?? 0) || undefined);

  if (stated) {
    return `${stated} `;
  }

  const authors = (input.rowsByTable.publication_authors ?? []).filter((row) => row.values.pub_row_id === pubRowId);
  const own = authors.find((row) => row.values.is_client === "yes");
  const position = Number(own?.values.position ?? 0);

  if (!position) {
    return "";
  }

  // Rows from before author counts were stored: first / second only.
  if (!own?.values.author_count) {
    return position === 1 ? "first-author " : position === 2 ? "second-author " : "";
  }

  const role = authorRole(
    position,
    authors.map((row) => ({ position: Number(row.values.position ?? 0), equalContrib: row.values.equal_contrib === "yes" })),
    Number(own?.values.author_count ?? 0) || undefined,
  );
  const adjective = authorRoleAdjective(role ?? undefined, position);

  return adjective ? `${adjective} ` : "";
}

function capitalized(value: string): string {
  return value.charAt(0).toUpperCase() + value.slice(1);
}

function round(value: number, digits: number): string {
  return value.toFixed(digits);
}

// --- B1 Media commentary ---------------------------------------------------------------------

export function mediaCommentaryBlocks(input: DraftInput): DraftBlock[] {
  const index = pubs(input);
  const summaries = rows(input, "media_summaries").filter(
    (row) => index.has(row.values.pub_row_id ?? "") && (num(row.values.outlet_count) ?? 0) > 0,
  );
  const coverage = rows(input, "media_coverage").filter((row) => index.has(row.values.pub_row_id ?? ""));
  const featured = coverage.filter((row) => row.values.featured === "yes");
  const tableRowsByPub = new Map<string, EvidenceRow[]>();

  for (const row of coverage) {
    if (quoteOk(row, "acclaim_quote") || quoteOk(row, "readership_quote")) {
      const list = tableRowsByPub.get(row.values.pub_row_id!) ?? [];
      list.push(row);
      tableRowsByPub.set(row.values.pub_row_id!, list);
    }
  }

  const outletTables = [...tableRowsByPub.entries()].filter(([, list]) => list.length >= 2);

  if (summaries.length === 0 && outletTables.length === 0 && featured.length === 0) {
    if (uploadedFigureIds(input, "media_commentary").length > 0) {
      warn(input, "Your media figure is not shown until media coverage is entered for IV.B1.", false);
    }

    return [];
  }

  const blocks: DraftBlock[] = [
    {
      kind: "heading",
      level: 3,
      text: "My original contributions have provoked widespread commentary in national or international media",
    },
  ];

  if (summaries.length > 0) {
    blocks.push({
      kind: "paragraph",
      runs: [
        t(
          `The ${summaries.length === 1 ? "paper" : "papers"} I published in scientific journals provoked widespread commentary in national and international media [`,
        ),
        { text: "", tableRef: "media_attention" },
        t("]."),
      ],
    });
    blocks.push({
      kind: "table",
      table: {
        id: "media_attention",
        caption: "Media attention to my publications",
        headers: ["No", "My Publication", "Media Attention"],
        rows: summaries.map((row, position) => {
          const pub = index.get(row.values.pub_row_id!)!;
          const count = num(row.values.outlet_count)!;

          if (row.evidenceItemIds.length === 0) {
            warn(input, `Attach the list of news outlets that discussed your ${pub.journal} paper.`);
          }

          return [
            [t(`${position + 1}`)],
            [t(pub.journal), ...cite(pub.evidenceItemIds)],
            [t(`${plural(count, "news outlet")} discussed this paper`), ...cite(row.evidenceItemIds)],
          ];
        }),
      },
    });
    blocks.push({
      kind: "paragraph",
      runs: [
        t(
          summaries.length === 1
            ? "The number of news outlets discussing my paper suggests a clear link between the scientific impact of this publication and its media attention."
            : "The number of news outlets discussing my papers suggests a clear link between the scientific impact of these publications and their media attention.",
        ),
      ],
    });
  }

  // Uploaded screenshots (e.g. a media-attention map) follow the summary.
  blocks.push(...uploadedFigureBlocks(input, "media_commentary"));

  for (const [pubRowId, list] of outletTables) {
    const pub = index.get(pubRowId)!;
    const tableId = `media_outlets_${pubRowId}`;

    blocks.push({
      kind: "paragraph",
      runs: [
        t(`The paper I published in ${pub.journal}`),
        ...cite(pub.evidenceItemIds),
        t(" provoked widespread commentary in national and international media as summarized in "),
        { text: "", tableRef: tableId },
        t(
          " below. The fact that multiple media outlets chose to highlight my research paper indicates the major significance of my research findings.",
        ),
      ],
    });
    blocks.push({
      kind: "table",
      table: {
        id: tableId,
        caption: `The paper I published in ${pub.journal} provoked widespread media attention`,
        headers: ["No", "Media outlet", "Readership", "News Headings", "Acclaim", "Evidence"],
        rows: list.map((row, position) => [
          [t(`${position + 1}`)],
          [t(row.values.outlet ?? "")],
          quoteOk(row, "readership_quote")
            ? [...rowQuote(row, "readership_quote"), ...cite([row.values.readership_evidence ?? ""].filter(Boolean))]
            : [t("—")],
          [t(row.values.headline ?? "")],
          quoteOk(row, "acclaim_quote") ? rowQuote(row, "acclaim_quote", "acclaim_emphasis") : [t("—")],
          [exhibit(row.evidenceItemIds)],
        ]),
      },
    });
  }

  featured.forEach((row, position) => {
    const pub = index.get(row.values.pub_row_id!)!;
    const outlet = row.values.outlet ?? "";

    if (row.evidenceItemIds.length === 0) {
      warn(input, `Attach the ${outlet} article PDF.`);
    }

    blocks.push({ kind: "heading", level: 4, numbered: false, text: `Example ${position + 1}: ${outlet}` });
    blocks.push({
      kind: "paragraph",
      runs: [
        t(`I published a ${authorPositionPrefix(input, pub.rowId)}paper in ${pub.journal}`),
        ...cite(pub.evidenceItemIds),
        t(`, which was covered by ${outlet} in an article entitled, “${row.values.headline?.trim() ?? ""}”`),
        ...cite(row.evidenceItemIds),
        t("."),
        ...(quoteOk(row, "readership_quote")
          ? [
              t(` ${outlet} describes its reach as follows: `),
              ...rowQuote(row, "readership_quote"),
              ...cite([row.values.readership_evidence ?? ""].filter(Boolean)),
              t("."),
            ]
          : []),
      ],
      aside: logoImage(row.values.outlet_logo),
    });

    // As in the reference: the article's own words first, then what they show.
    if (quoteOk(row, "excerpt")) {
      blocks.push({ kind: "paragraph", runs: [t("Below are excerpts from the news article:")] });
      blocks.push({
        kind: "paragraph",
        runs: [...rowQuote(row, "excerpt", "excerpt_emphasis"), ...cite(row.evidenceItemIds), t(".")],
      });
    }

    // The reasoning step: the user's accepted (checked) paragraph, or the template's.
    blocks.push({ kind: "paragraph", runs: [t(argumentFor(input, `media.${row.id}`) ?? mediaConclusion(position, outlet))] });
  });

  return blocks;
}

/** Varied closings for featured news examples. */
function mediaConclusion(position: number, outlet: string): string {
  const closings = [
    "The fact that such a major media outlet chose to highlight my research paper indicates the major significance of my research findings.",
    `That ${outlet} chose to report on my paper for its readers shows that my findings matter beyond the laboratory, which indicates their major significance to the field.`,
    `Coverage by ${outlet} brought my findings to a broad audience; news outlets select research of evident importance, so this coverage indicates the major significance of my work.`,
  ];

  return closings[position % closings.length]!;
}

// --- B2 Citation history -----------------------------------------------------------------------

export function citationHistoryBlocks(input: DraftInput): DraftBlock[] {
  const v = (id: string) => num(input.inputs[id]);
  const total = v("openalex_total");
  const works = v("openalex_citing_works");
  const institutes = v("citing_institutes");
  const countries = v("citing_countries");
  const fields = v("citing_fields");
  const funders = v("citing_funders");
  const continents = listPhrase(input.inputs.citing_continents);
  const notable = listPhrase(input.inputs.notable_institutions);
  const countryCounts = citingCountryCounts(input);

  if (total === null || total <= 0) {
    return [];
  }

  // Elpis's citation analysis (OpenAlex, Europe PMC, Semantic Scholar) is the exhibit.
  const analysis = (): TextRun[] => inputCite(input, "openalex_evidence", "the citation analysis (run Major significance)");
  const map = countryCounts.length >= 2;
  // The generated world map, and any figure the user uploaded for this part.
  const figureIds = [...(map ? ["citation_map"] : []), ...uploadedFigureIds(input, "citation_history")];
  const mapRef: TextRun[] = figureIds.length > 0 ? [{ text: "", optionalRefs: { figures: figureIds } }] : [];
  const runs: TextRun[] = [
    t("The extent to which my original scholarship has influenced the field is evidenced by the recognition of my work by other scientists."),
    t(
      ` As per the record from OpenAlex, an open index of the world’s scholarly literature, my work has been cited a total of ${total} times${
        works !== null && works > 0 && works !== total ? ` by ${plural(works, "publication")}` : ""
      }`,
    ),
    ...analysis(),
    t("."),
  ];

  if (institutes !== null && institutes > 0) {
    runs.push(t(` The scientists who have cited my work hail from ${plural(institutes, "institute")}`));

    if (countries !== null && countries > 0) {
      runs.push(t(` spread across ${countries} different countries and territories${continents ? `, which are distributed throughout ${continents}` : ""}`));
    }

    runs.push(...mapRef, t("."));
  } else if (countries !== null && countries > 0) {
    runs.push(t(` Scientists from ${countries} different countries and territories${continents ? ` across ${continents}` : ""} have cited my work`), ...mapRef, t("."));
  }

  if ((countries ?? 0) >= 2) {
    runs.push(t(" Therefore, I conclude my work has received international acclaim."));
  }

  if ((fields ?? 0) > 0 || (funders ?? 0) > 0) {
    runs.push(t(` Moreover, researchers working in ${(fields ?? 0) > 0 ? plural(fields!, "field") : "many fields"}`));

    if ((funders ?? 0) > 0) {
      runs.push(t(` – whose work has been funded by ${plural(funders!, "funding agency", "funding agencies")} worldwide –`));
    }

    runs.push(t(" have cited my papers, which indicates the wide impact of my research findings."));
  }

  if (notable) {
    runs.push(t(` Finally, researchers working in top-tier institutions such as ${notable} cited my work, which indicates the major significance of my research findings.`));
  }

  return [
    { kind: "heading", level: 3, text: "Citation history indicates major significance of my research findings" },
    { kind: "paragraph", runs },
    ...(map
      ? [
          {
            kind: "figure" as const,
            figure: {
              id: "citation_map",
              caption: "The geographical distribution of the citations my work has received",
              chart: { type: "world" as const, countries: countryCounts },
            },
          },
        ]
      : []),
    ...uploadedFigureBlocks(input, "citation_history"),
  ];
}

/**
 * "A, B and C" from a stored list: "; "-separated (names may hold commas), or
 * a plain ", " list; a value already written as a phrase ("… and …") is kept.
 */
export function listPhrase(value: string | undefined): string {
  const raw = (value ?? "").trim();

  if (!raw) return "";
  if (raw.includes(";")) return oxfordList(raw.split(";").map((part) => part.trim()).filter(Boolean));
  if (/\band\b/.test(raw)) return raw;

  return oxfordList(raw.split(",").map((part) => part.trim()).filter(Boolean));
}

/** The citing researchers' countries (ISO alpha-2 and how many citing papers), from the citations job. */
export function citingCountryCounts(input: DraftInput): { code: string; count: number }[] {
  try {
    const parsed = JSON.parse(input.inputs.citing_country_counts ?? "[]") as unknown;

    return Array.isArray(parsed)
      ? parsed
          .filter((entry): entry is { code: string; count: number } => typeof entry?.code === "string" && /^[A-Z]{2}$/.test(entry.code) && Number(entry.count) > 0)
          .map((entry) => ({ code: entry.code, count: Number(entry.count) }))
      : [];
  } catch {
    return [];
  }
}

// --- B3 Widely cited and implemented ------------------------------------------------------------

function citingWorks(input: DraftInput): EvidenceRow[] {
  const index = pubs(input);

  // The worked examples lead Table 5; the rest keep their order.
  return rows(input, "citing_works")
    .filter((row) => index.has(row.values.pub_row_id ?? "") && (row.values.commentary ?? "").trim() !== "")
    .map((row, position) => ({ row, position }))
    .sort((a, b) => Number(b.row.values.featured === "yes") - Number(a.row.values.featured === "yes") || a.position - b.position)
    .map(({ row }) => row);
}

export function citedByOthersBlocks(input: DraftInput): DraftBlock[] {
  const works = citingWorks(input);

  if (works.length === 0) {
    return [];
  }

  const appendix = works.some((row) => quoteOk(row, "excerpt"));
  const andAppendix = appendix ? " and Appendix A" : "";

  for (const row of works) {
    if (row.evidenceItemIds.length === 0) {
      warn(input, `Attach the citing paper for “${row.values.commentary}”.`);
    }
  }

  return [
    { kind: "heading", level: 3, text: "My scientific contributions have been widely cited and implemented by others" },
    {
      kind: "paragraph",
      runs: [
        t("The USCIS Policy Manual reads, "),
        ...standard("uscis_pm_criterion5", "widespread_commentary"),
        ...refCite(input, "uscis_pm_criterion5", "the USCIS Policy Manual excerpt (Criterion 5)"),
        t("."),
      ],
    },
    {
      kind: "paragraph",
      runs: [
        t("As summarized in "),
        { text: "", tableRef: "cited_by_others" },
        t(
          `${andAppendix}, my research has been widely followed by my peers all over the world.${
            appendix
              ? " Appendix A further illustrates how my research findings have opened doors of further exploration for other researchers, and have consequently been highlighted, followed, and adopted by others, as reported in their own published works."
              : ""
          }`,
        ),
      ],
    },
    {
      kind: "table",
      table: {
        id: "cited_by_others",
        caption: "My scientific contributions have been widely cited and implemented by others",
        headers: ["No", "Commentary from others working in the field", "Evidence"],
        rows: works.map((row, position) => [
          [t(`${position + 1}`)],
          [t(withoutScareQuotes(row.values.commentary!.trim()))],
          [exhibit(row.evidenceItemIds)],
        ]),
      },
    },
    ...workedExampleBlocks(input, works),
    ...((): DraftBlock[] => {
      const summary = argumentFor(input, "citing_summary");

      return summary ? [{ kind: "paragraph", runs: [t(summary)] }] : [];
    })(),
    {
      kind: "paragraph",
      runs: [
        t(
          "Given the USCIS’s stance that ‘[P]ublished research that has provoked widespread commentary on its importance from others working in the field ... may be probative of the significance of the person’s contributions to the field of endeavor,’ and with the objective, pre-existing evidence presented in ",
        ),
        { text: "", tableRef: "cited_by_others" },
        t(
          `${andAppendix} demonstrating that my published research has indeed provoked widespread commentary from others in the field, I respectfully request that you consider these citations as evidence of the major significance of my research findings.`,
        ),
      ],
    },
  ];
}

// --- Expert letters ------------------------------------------------------------------------------

const RELATIONSHIP: Record<string, string> = {
  independent: "Independent expert",
  collaborator: "Collaborator",
  supervisor: "Supervisor or mentor",
};

/**
 * The signed recommendation letters: who wrote them, how they know the
 * petitioner, and their own words about the work (only sentences found word
 * for word in the letter).
 */
export function expertLetterBlocks(input: DraftInput): DraftBlock[] {
  const letters = rows(input, "recommendation_letters").filter((row) => (row.values.writer_name ?? "").trim());
  const signed = letters.filter((row) => row.evidenceItemIds.length > 0);

  for (const row of letters) {
    if (row.evidenceItemIds.length === 0) warn(input, `Attach the signed letter from ${row.values.writer_name!.trim()} so it can be cited.`);
  }

  if (signed.length === 0) {
    return [];
  }

  const independent = signed.filter((row) => row.values.relationship === "independent").length;
  const position = (row: EvidenceRow) => [row.values.writer_title?.trim(), row.values.writer_institution?.trim()].filter(Boolean).join(", ");
  const blocks: DraftBlock[] = [
    { kind: "heading", level: 3, text: "Experts in my field attest to the major significance of my contributions" },
    {
      kind: "paragraph",
      runs: [
        t(
          `The significance of my contributions is confirmed by ${numberWord(signed.length)} expert${signed.length === 1 ? "" : "s"} in my field${
            independent > 0 ? `, ${independent === signed.length ? (signed.length === 1 ? "who has" : "all of whom have") : `${numberWord(independent)} of whom ${independent === 1 ? "has" : "have"}`} never worked with me` : ""
          }, in the letter${signed.length === 1 ? "" : "s"} summarized in `,
        ),
        { text: "", tableRef: "expert_letters" },
        t("."),
      ],
    },
    {
      kind: "table",
      table: {
        id: "expert_letters",
        caption: "Letters from experts in my field",
        headers: ["No", "Expert", "Position and institution", "Relationship", "Evidence"],
        rows: signed.map((row, index) => [
          [t(`${index + 1}`)],
          [t(row.values.writer_name!.trim())],
          [t(position(row) || "—")],
          [t(RELATIONSHIP[row.values.relationship ?? ""] ?? "—")],
          [exhibit(row.evidenceItemIds)],
        ]),
      },
    },
  ];

  for (const row of signed) {
    if (!quoteOk(row, "quote")) continue;

    const who = row.values.writer_name!.trim();
    const where = position(row);
    const runs: TextRun[] = [t(`${who}${where ? `, ${where},` : ""} writes: `), ...rowQuote(row, "quote", "quote_emphasis"), ...cite(row.evidenceItemIds)];

    if (quoteOk(row, "quote_2")) {
      runs.push(t(" and adds: "), ...rowQuote(row, "quote_2", "quote_2_emphasis"), ...cite(row.evidenceItemIds));
    }

    runs.push(t("."));
    blocks.push({ kind: "paragraph", runs });
  }

  return blocks;
}

/** "twice" / "five times" for how often a citing paper cites the petitioner's paper. */
function timesPhrase(count: number): string {
  return count === 1 ? "once" : count === 2 ? "twice" : `${numberWord(count)} times`;
}

/** Where the citing paper uses the work, in plain words ("its Results and Discussion"). */
function sectionsPhrase(value: string | undefined): string {
  const sections = (value ?? "")
    .split(/[,;|]/)
    .map((section) => section.trim())
    .filter(Boolean);

  return sections.length > 0 ? `in its ${oxfordList(sections)}` : "";
}

/**
 * The 2–3 worked examples chosen by the citations job (cited most often, in
 * the parts of a paper that matter): the plain-language account of how the
 * researchers used the work, how often they cite it, and a sentence quoted
 * from their paper (only when it was found word for word in the filed PDF).
 */
function workedExampleBlocks(input: DraftInput, works: EvidenceRow[]): DraftBlock[] {
  const featured = works.filter((row) => row.values.featured === "yes" && (row.values.narrative ?? "").trim());

  if (featured.length === 0) {
    return [];
  }

  const blocks: DraftBlock[] = [
    {
      kind: "paragraph",
      runs: [
        t(
          featured.length === 1
            ? "The example below shows in detail how other researchers have built on my work."
            : `The ${numberWord(featured.length)} examples below show in detail how other researchers have built on my work.`,
        ),
      ],
    },
  ];

  featured.forEach((row, position) => {
    const times = num(row.values.times_cited);
    const where = sectionsPhrase(row.values.sections);
    const runs: TextRun[] = [t(withoutScareQuotes(row.values.narrative!.trim()))];

    if (times !== null && times > 0) {
      runs.push(t(` Their paper cites my work ${timesPhrase(times)}${where ? ` ${where}` : ""}`), ...cite(row.evidenceItemIds), t("."));
    } else {
      runs.push(...cite(row.evidenceItemIds));
    }

    if (quoteOk(row, "excerpt")) {
      runs.push(t(" They write: "), ...rowQuote(row, "excerpt", "excerpt_emphasis"), ...cite(row.evidenceItemIds), t("."));
    }

    blocks.push({ kind: "heading", level: 4, numbered: false, text: `Example ${position + 1}: ${withoutScareQuotes(row.values.commentary!.trim())}` });
    blocks.push({ kind: "paragraph", runs });
  });

  return blocks;
}

/** Appendix A: for each citing work, how it used the petitioner's research, with its own words. */
export function appendixBlocks(input: DraftInput): DraftBlock[] {
  const works = citingWorks(input).filter((row) => quoteOk(row, "excerpt"));

  return works.flatMap((row, position): DraftBlock[] => [
    { kind: "heading", level: 4, numbered: false, text: `${position + 1}. ${withoutScareQuotes(row.values.commentary!.trim())}` },
    ...((row.values.narrative ?? "").trim() ? [{ kind: "paragraph" as const, runs: [t(withoutScareQuotes(row.values.narrative!.trim()))] }] : []),
    { kind: "paragraph", runs: [...rowQuote(row, "excerpt", "excerpt_emphasis"), ...cite(row.evidenceItemIds), t(".")] },
  ]);
}

// --- B4 Journals accept only significant work -------------------------------------------------------

function significanceConclusion(position: number, journal: string, papers: number): string {
  const publication = papers === 1 ? "publication" : "publications";
  const serves = papers === 1 ? "serves" : "serve";

  switch (position % 5) {
    case 0:
      return `Given ${possessive(journal)} commitment to publishing significant research, the inclusion of my findings in its publication affirms the significance of my research. Thus, my ${publication} in ${journal} ${serves} as further evidence of the strong scientific caliber of my research findings.`;
    case 1:
      return `Given ${possessive(journal)} commitment to publishing important papers, my ${publication} in ${journal} ${serves} as further evidence of the strong scientific caliber of my research findings.`;
    case 2:
      return `As ${journal} is known for publishing papers that showcase significant advances, the inclusion of my findings in its publication underscores the substantial importance of my research. Hence, my ${publication} in ${journal} ${serves} as additional validation of the major significance of my research findings.`;
    case 3:
      return `As ${journal} is renowned for publishing significant research, the inclusion of my findings in this journal serves as further evidence spotlighting the significant impact of my research contribution.`;
    default:
      return `Given ${possessive(journal)} focus on significant research, the publication of my manuscript in this journal serves as yet another testament to the substantial significance of my research findings.`;
  }
}

export const MAX_SIGNIFICANCE_EXAMPLES = 5;

export function journalSignificanceBlocks(input: DraftInput): DraftBlock[] {
  const index = pubs(input);
  const journals = new Map<string, { name: string; pubs: PublicationRef[] }>();

  for (const pub of index.values()) {
    const key = normalizeJournalName(pub.journal);

    if (key) {
      const entry = journals.get(key) ?? { name: pub.journal, pubs: [] };
      entry.pubs.push(pub);
      journals.set(key, entry);
    }
  }

  const examples = [...journals.entries()]
    .map(([key, entry]) => ({ ...entry, quote: registryQuotes(input, "journal", key, "significance")[0] }))
    .filter((entry) => entry.quote)
    .sort((a, b) => b.pubs.length - a.pubs.length)
    .slice(0, MAX_SIGNIFICANCE_EXAMPLES);

  if (examples.length === 0) {
    return [];
  }

  const blocks: DraftBlock[] = [
    {
      kind: "heading",
      level: 3,
      text: "The journals where I published my findings accept only significant research findings",
    },
    {
      kind: "paragraph",
      runs: [
        t(
          examples.length === 1
            ? "The journals where I have published my work accept only research of significance to the field, as the example below shows."
            : `The journals where I have published my work accept only research of significance to the field, as the ${examples.length} examples below show.`,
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
        t(`]. ${significanceConclusion(position, example.name, example.pubs.length)}`),
      ],
    });
  });

  if (examples.length > 1) {
    const names = examples.map((example) => example.name);
    blocks.push({
      kind: "paragraph",
      runs: [
        t(
          `Because ${names.slice(0, -1).join(", ")} and ${names[names.length - 1]} accept only findings their editors and reviewers judge to be significant, my publications in these journals are evidence that my contributions are of major significance to the field.`,
        ),
      ],
    });
  }

  return blocks;
}

// --- B5 Criteria for selection of reviewers -----------------------------------------------------------

/**
 * The journals the petitioner reviewed for, grouped by the criteria page that
 * applies to them: a journal's own reviewer-selection quote (found by the
 * reviewers job), or its publisher's (entered earlier in Your record). Several
 * journals sharing one publisher page are written as one paragraph.
 */
export function reviewerCriteriaBlocks(input: DraftInput): DraftBlock[] {
  const profiles = input.rowsByTable.journal_profiles ?? [];
  const profileOf = new Map(profiles.map((row) => [row.values.journal_key ?? "", row]));
  const reviews = rows(input, "manuscript_reviews");
  interface Group {
    quote: ReturnType<typeof registryQuotes>[number];
    journals: Map<string, string>;
    reviews: EvidenceRow[];
    certificate?: string;
    publisher: string;
  }
  const groups = new Map<string, Group>();

  for (const review of reviews) {
    const journal = review.values.journal?.trim() ?? "";
    const key = normalizeJournalName(journal);

    if (!key) continue;

    const publisher = profileOf.get(key)?.values.publisher?.trim() ?? "";
    const own = registryQuotes(input, "journal", key, "reviewer_criteria")[0];
    const publisherRow = publisher ? rows(input, "publisher_profiles").find((row) => normalizeText(row.values.publisher ?? "") === normalizeText(publisher)) : undefined;
    const theirs = publisher ? registryQuotes(input, "publisher", normalizeText(publisher), "reviewer_criteria")[0] : undefined;
    const quote = own ?? theirs;

    if (!quote) continue;

    // One paragraph per criteria text (e.g. one publisher page covering several journals).
    const groupKey = `${normalizeText(publisher)}|${normalizeText(quote.text)}`;
    const group: Group = groups.get(groupKey) ?? { quote, journals: new Map<string, string>(), reviews: [], publisher, certificate: publisherRow?.values.reviewer_certificate?.trim() || undefined };
    group.journals.set(key, journal);
    group.reviews.push(review);
    groups.set(groupKey, group);
  }

  const blocks: DraftBlock[] = [];

  for (const group of groups.values()) {
    const names = [...group.journals.values()];
    const several = names.length > 1;
    const where = several ? (group.publisher ? `${group.publisher} journals (${oxfordList(names)})` : oxfordList(names)) : names[0]!;
    const evidence = group.certificate ? [group.certificate] : [...new Set(group.reviews.flatMap((row) => reviewEvidence(row)))];
    const mentionsContribution = /significant contribution/i.test(group.quote.text);
    const invited =
      group.reviews.length >= 2
        ? `Since I was frequently invited to review manuscripts submitted to ${several ? "these journals" : names[0]}`
        : `Since I was invited to review a manuscript submitted to ${names[0]}`;

    if (blocks.length === 0) {
      blocks.push({ kind: "heading", level: 3, text: "Criteria for selection of reviewers" });
    }

    const runs: TextRun[] = [
      t(`I reviewed ${plural(group.reviews.length, "manuscript")} submitted to ${where}`),
      ...cite(evidence),
      t(`. ${several && group.publisher ? `${group.publisher} states` : "The journal states"}, `),
      ...quoteRuns(group.quote.text, group.quote.emphasis),
      t(" ["),
      exhibit([group.quote.sourceId]),
      t("]."),
    ];

    // The journal's own stated rejection (or acceptance) rate, when found.
    for (const [key, name] of group.journals) {
      const profile = profileOf.get(key);
      const acceptance = num(profile?.values.acceptance_rate);
      const rateEvidence = profile?.values.acceptance_evidence?.trim();

      if (acceptance === null || acceptance <= 0 || acceptance >= 100 || !rateEvidence) continue;

      runs.push(
        profile!.values.acceptance_from_rejection === "yes"
          ? t(` ${name} has a rejection rate of ${Math.round((100 - acceptance) * 10) / 10}%`)
          : t(` ${name} accepts only ${acceptance}% of the manuscripts submitted to it`),
        ...cite([rateEvidence]),
        t(", so it relies on qualified reviewers to judge which work is worth publishing."),
      );
    }

    runs.push(
      t(
        mentionsContribution
          ? ` ${invited}, and the criteria for selection of reviewers include having made a significant contribution to the field, it stands to reason that I must have made a significant contribution to the field.`
          : ` ${invited}, and ${several ? "these journals select" : "the journal selects"} reviewers according to the criteria quoted above, my selection as a reviewer reflects the significance of my contributions to the field.`,
      ),
    );
    blocks.push({ kind: "paragraph", runs });
  }

  return blocks;
}

/** A review's evidence: its completion email (required), else its PDFs. */
function reviewEvidence(row: EvidenceRow): string[] {
  const completion = row.values.completion_pdf?.trim();

  return completion ? [completion] : row.evidenceItemIds;
}

// --- B6 Selective recognition ----------------------------------------------------------------------------

export function selectiveRecognitionBlocks(input: DraftInput): DraftBlock[] {
  const index = pubs(input);
  const items = rows(input, "selective_recognitions").filter((row) => index.has(row.values.pub_row_id ?? ""));
  const blocks: DraftBlock[] = [];

  for (const row of items) {
    const results = num(row.values.results_count);
    const selected = num(row.values.selected_count);

    if (results === null || selected === null || selected >= results) {
      warn(input, "A selective-recognition entry needs the number of search results and a smaller number of selected articles.");
      continue;
    }

    if (blocks.length === 0) {
      blocks.push({
        kind: "heading",
        level: 3,
        text: "The selective recognition of my paper among a small number of impactful studies",
      });
    }

    const pub = index.get(row.values.pub_row_id!)!;
    const keyword = row.values.keyword?.trim() ?? "";

    const review = [row.values.highlight_evidence ?? ""].filter(Boolean);

    blocks.push({
      kind: "paragraph",
      runs: [
        t(`A PubMed search using the keyword “${keyword}” yielded ${results} results`),
        ...cite([row.values.search_evidence ?? ""].filter(Boolean)),
        t(
          `. Out of these ${results} results, ${row.values.authors?.trim() || NEEDS_INPUT_TEXT} chose to highlight only ${selected} articles that were deemed impactful, including one of my own`,
        ),
        ...cite(pub.evidenceItemIds),
        ...(review.length > 0 ? [t(", in their review"), ...cite(review)] : []),
        t("."),
        ...(quoteOk(row, "quote") ? [t(" They write: "), ...rowQuote(row, "quote", "quote_emphasis"), ...cite(review), t(".")] : []),
        t(
          ` The inclusion of my paper among the ${selected} selected from ${results} indicates that my research is distinguished and viewed as being majorly significant in the field.`,
        ),
      ],
    });
  }

  return blocks;
}

// --- Metrics -------------------------------------------------------------------------------------------

interface MetricRow {
  pub: PublicationRef;
  row: EvidenceRow;
}

function metrics(input: DraftInput): MetricRow[] {
  const index = pubs(input);

  return (input.rowsByTable.publication_metrics ?? [])
    .filter((row) => index.has(row.values.pub_row_id ?? ""))
    .map((row) => ({ pub: index.get(row.values.pub_row_id!)!, row }));
}

// --- B7 RCR -------------------------------------------------------------------------------------------------

export function rcrBlocks(input: DraftInput): DraftBlock[] {
  const high = metrics(input)
    .filter(({ row }) => (num(row.values.rcr) ?? 0) > 1)
    .sort((a, b) => num(b.row.values.rcr)! - num(a.row.values.rcr)!);

  if (high.length === 0) {
    return [];
  }

  const count = high.length;
  const works = count === 1 ? "works has" : "works have";
  const their = count === 1 ? "its RCR is" : "their RCR is";
  const statement = `${count === 1 ? "one" : numberWord(count)} of my peer-reviewed ${works} higher citation impact than the average NIH-funded article published in the same field and year`;

  return [
    { kind: "heading", level: 3, text: "My publications received higher Relative Citation Ratio (RCR)" },
    {
      kind: "paragraph",
      runs: [
        t(
          "The Relative Citation Ratio (RCR) is an article-level citation metric developed at the National Institutes of Health (NIH). Its developers describe it as follows: ",
        ),
        ...standard("rcr_method", "rcr_definition"),
        ...refCite(input, "rcr_method", "the article that defines the Relative Citation Ratio (Hutchins et al., 2016)"),
        t(
          ". An RCR above 1.0 therefore indicates that an article has been cited more than the benchmark of NIH-funded articles in its field.",
        ),
      ],
    },
    {
      kind: "paragraph",
      runs: [
        t("As shown in "),
        { text: "", tableRef: "rcr" },
        t(`, ${statement} (i.e. ${their} >1.0; iCite tool)`),
        ...inputCite(input, "icite_evidence", "the NIH iCite printout (press Run on Major significance)"),
        t("."),
      ],
    },
    { kind: "pullquote", runs: [t(`“${capitalized(statement)} (i.e. ${their} >1.0)”`)] },
    {
      kind: "table",
      table: {
        id: "rcr",
        caption: capitalized(statement),
        headers: ["No", "PMID", "Year", "Journal", "RCR"],
        rows: high.map(({ pub, row }, position) => [
          [t(`${position + 1}`)],
          [t(pub.pmid || "—")],
          [t(pub.year)],
          [t(pub.journal)],
          [t(row.values.rcr!)],
        ]),
      },
    },
  ];
}

// --- B8 Semantic Scholar ------------------------------------------------------------------------------------

export function influentialCitationBlocks(input: DraftInput): DraftBlock[] {
  const listed = metrics(input)
    .filter(({ row }) => (num(row.values.influential) ?? 0) > 0)
    .sort((a, b) => a.pub.number - b.pub.number);

  if (listed.length === 0) {
    return [];
  }

  return [
    { kind: "heading", level: 3, text: "Semantic Scholar lists my publications as “Highly Influential Citations”" },
    {
      kind: "paragraph",
      runs: [
        ...standard("semantic_scholar_influential", "influential_definition"),
        ...refCite(input, "semantic_scholar_influential", "the Semantic Scholar FAQ on Highly Influential Citations"),
        t(". "),
        { text: "", tableRef: "influential" },
        t(", which highlights my publications with highly influential citations (Source: Semantic Scholar), further solidifies the major significance of my scientific contribution."),
      ],
    },
    {
      kind: "table",
      table: {
        id: "influential",
        caption: "List of my publications with highly influential citations (Source: Semantic Scholar)",
        headers: ["No", "Year", "Journal", "Title of the manuscript"],
        rows: listed.map(({ pub }, position) => [[t(`${position + 1}`)], [t(pub.year)], [t(pub.journal)], [t(pub.title)]]),
      },
    },
  ];
}

// --- B9 FCR ----------------------------------------------------------------------------------------------------

/** FCR acclaim sentences quoted in full (the rest are in the table). */
export const MAX_FCR_EXAMPLES = 3;

export function fcrBlocks(input: DraftInput): DraftBlock[] {
  const listed = metrics(input)
    .filter(({ row }) => num(row.values.fcr) !== null)
    .sort((a, b) => num(b.row.values.fcr)! - num(a.row.values.fcr)!);

  if (listed.length === 0) {
    return [];
  }

  for (const { pub, row } of listed) {
    if (!row.values.fcr_evidence) {
      warn(input, `The Dimensions page for your ${pub.journal} (${pub.year}) paper is not filed yet: press Run on Major significance.`);
    }
  }

  const values = listed.map(({ row }) => num(row.values.fcr)!);
  const average = values.reduce((sum, value) => sum + value, 0) / values.length;
  const top = listed[0]!;
  const topFcr = num(top.row.values.fcr)!;
  const extremely = listed.filter(({ row }) => row.values.fcr_acclaim === "extremely highly cited").length;
  const highly = listed.filter(({ row }) => row.values.fcr_acclaim === "highly cited").length;
  // The FCR is described by Dimensions' own sentence on each paper's page (no separate "about" quote).
  const blocks: DraftBlock[] = [
    { kind: "heading", level: 3, text: "My publications received higher Field Citation Ratio (FCR)" },
  ];

  const analysis: TextRun[] = [];

  if (average > 1) {
    const times = Math.round(average);
    analysis.push(
      t("Based on the data presented in "),
      { text: "", tableRef: "fcr" },
      t(
        `, my publications demonstrate an average FCR of ${round(average, 2)}, indicating that they have received ${
          times >= 2 ? `approximately ${times} times more citations` : "more citations"
        } compared to similarly-aged articles in their subject area.`,
      ),
    );
  }

  if (topFcr > 1) {
    analysis.push(
      t(
        `${analysis.length > 0 ? " " : ""}The FCR of the paper I published in ${top.pub.journal} is ${top.row.values.fcr}, indicating that my paper received ${top.row.values.fcr} times the average number of citations for its Fields of Research, providing clear, objective evidence of the impact and influence of my work.`,
      ),
    );
  }

  if (analysis.length > 0) {
    blocks.push({ kind: "paragraph", runs: analysis });
  }

  if (extremely + highly > 0) {
    const papers = (count: number) => `${count === 1 ? "one" : count} of my papers`;
    const parts = [
      extremely > 0 ? `${papers(extremely)} received the acclaim, \u201cextremely highly cited\u201d` : "",
      highly > 0 ? `${papers(highly)} received the acclaim, \u201chighly cited\u201d` : "",
    ].filter(Boolean);
    const sentence = `According to the objective evidence from Dimensions, ${parts.join(", and ")}`;
    blocks.push({ kind: "paragraph", runs: [t(`${sentence} [`), { text: "", tableRef: "fcr" }, t("].")] });
    blocks.push({ kind: "pullquote", runs: [t(`“${sentence}.”`)] });
  }

  // The highest-FCR papers with Dimensions' own wording, as worked examples
  // (the table lists every paper).
  listed
    .filter(({ row }) => quoteOk(row, "fcr_quote"))
    .slice(0, MAX_FCR_EXAMPLES)
    .forEach(({ pub, row }, position) => {
      blocks.push({
        kind: "paragraph",
        runs: [
          t(`${position === 0 ? "For example" : "Likewise"}, the paper I published in ${pub.journal}`),
          ...cite(pub.evidenceItemIds),
          t(" received the following acclaim: "),
          ...rowQuote(row, "fcr_quote"),
          ...cite([row.values.fcr_evidence ?? ""].filter(Boolean)),
          t("."),
        ],
      });
    });

  blocks.push({
    kind: "table",
    table: {
      id: "fcr",
      caption: "Impact of my publications (Source: Dimensions)",
      headers: ["No", "Year", "Journal", "Title of the manuscript", "FCR", "Acclaim", "Evidence"],
      rows: [
        ...listed.map(({ pub, row }, position) => [
          [t(`${position + 1}`)],
          [t(pub.year)],
          [t(pub.journal)],
          [t(pub.title)],
          [t(row.values.fcr!)],
          [t(row.values.fcr_acclaim ? `“${capitalized(row.values.fcr_acclaim)}”` : "—")],
          [exhibit([row.values.fcr_evidence ?? ""].filter(Boolean))],
        ]),
        [[t("")], [t("")], [t("")], [t("Average", { bold: true })], [t(round(average, 2), { bold: true })], [t("")], [t("")]],
      ],
    },
  });

  return blocks;
}

// --- B10 Nobel laureate comparison --------------------------------------------------------------------------------

export function nobelComparisonBlocks(input: DraftInput): DraftBlock[] {
  const year = input.inputs.nobel_year?.trim();
  const field = input.inputs.nobel_field?.trim() || input.profile.field;
  const all = rows(input, "nobel_papers").filter((row) => num(row.values.citations) !== null);
  // Elpis's own comparison (Europe PMC counts for every paper) when it has run.
  const found = all.filter((row) => row.values.source === "elpis");
  const laureates = found.length > 0 ? found : all;

  if (!year || laureates.length === 0) {
    return [];
  }

  const chosenPub = input.inputs.nobel_my_pub_row_id ? pubs(input).get(input.inputs.nobel_my_pub_row_id) : undefined;
  const mine =
    found.length > 0 && chosenPub && num(input.inputs.nobel_my_citations) !== null
      ? {
          pub: chosenPub,
          row: { values: { citations: input.inputs.nobel_my_citations!, rcr: input.inputs.nobel_my_rcr ?? "" } } as unknown as EvidenceRow,
        }
      : metrics(input)
          .filter(({ pub, row }) => pub.year === year && num(row.values.citations) !== null)
          .sort((a, b) => num(b.row.values.citations)! - num(a.row.values.citations)!)[0];

  if (!mine) {
    warn(input, `Add a ${year} publication with its citation count to compare with the Nobel laureates' papers.`);

    return [];
  }

  const myCitations = num(mine.row.values.citations)!;
  const myRcr = num(mine.row.values.rcr);
  const average = laureates.reduce((sum, row) => sum + num(row.values.citations)!, 0) / laureates.length;
  const best = Math.max(...laureates.map((row) => num(row.values.citations)!));
  const rcrValues = laureates.map((row) => num(row.values.rcr)).filter((value): value is number => value !== null);
  const averageRcr = rcrValues.length > 0 ? rcrValues.reduce((a, b) => a + b, 0) / rcrValues.length : null;

  // Within 15% below the laureates' average still reads as "comparable".
  const comparable = myCitations <= average && myCitations * 1.15 >= average;

  if (myCitations <= average && !comparable) {
    warn(
      input,
      `Your ${year} paper has ${myCitations} citations, not more than the laureates' average of ${round(average, 1)}; the Nobel comparison is left out because it would not support your case.`,
      false,
    );

    return [];
  }

  const rationale = (id: string): TextRun[] => {
    const value = input.inputs[id]?.trim();

    return value ? [t(" ["), exhibit([value]), t("]")] : [];
  };
  const n = laureates.length;
  const tableRows = nobelTableOrder(
    laureates.map((row) => ({
      author: row.values.laureate?.trim() ?? "",
      pmid: row.values.pmid ?? "",
      journal: row.values.journal ?? "",
      citations: num(row.values.citations)!,
      rcr: row.values.rcr ?? "",
      me: false,
    })),
    {
      author: input.profile.fullName,
      pmid: mine.pub.pmid,
      journal: mine.pub.journal,
      citations: myCitations,
      rcr: mine.row.values.rcr ?? "",
      me: true,
    },
  );

  const blocks: DraftBlock[] = [
    {
      kind: "heading",
      level: 3,
      text:
        n === 1
          ? "Citations to my paper are comparable to citations to a Nobel laureate\u2019s paper published in the same year"
          : `Citations to my paper are comparable to citations to ${n} Nobel laureates\u2019 papers published in the same year`,
    },
    {
      kind: "paragraph",
      runs: [
        t("The USCIS Policy Manual reads, "),
        ...standard("uscis_pm_criterion5", "highly_cited"),
        ...refCite(input, "uscis_pm_criterion5", "the USCIS Policy Manual excerpt (Criterion 5)"),
        t("."),
      ],
    },
    {
      kind: "paragraph",
      runs: [
        t(
          `To objectively assess whether I meet the standard set forth by the USCIS, I selected ${n === 1 ? "a paper" : `${numberWord(n)} papers`} published in ${year} by Nobel laureates in the field of ${field} and compared them with my paper published in the same year. Below is the detailed rationale for this choice:`,
        ),
      ],
    },
    {
      kind: "bullets",
      items: [
        [
          t("(1) Given that the number of citations to scientists’ publications is correlated with other assessments of scientists’ impact or influence"),
          ...rationale("rationale_correlation_evidence"),
          // Stated only with its source filed: an unsourced premise is left out.
          ...(input.inputs.rationale_laureates_evidence?.trim()
            ? [t(", and that Nobel laureates tend to be more highly cited than the average scientist"), ...rationale("rationale_laureates_evidence")]
            : []),
          t(", I chose to compare the citation score of my paper with those authored by Nobel laureates."),
        ],
        [
          t("(2) As different fields have different intrinsic citation rates"),
          ...rationale("rationale_fields_evidence"),
          t(`, I chose to compare the citation scores of my paper with papers authored by Nobel laureates whose research field is the same as mine – ${field}.`),
        ],
        [
          t("(3) Since older publications have more time to accrue citations than newer publications"),
          ...rationale("rationale_age_evidence"),
          t(`, I chose to compare the citation scores of the papers published in the same time period – year ${year}.`),
        ],
      ],
    },
    {
      kind: "paragraph",
      runs: [
        t(
          `To summarize, I chose (1) papers published in the same year (${year}), which were (2) authored by Nobel laureates who (3) work in the same field (${field}), and compared them against my paper published in the same year. In other words, I compared “apple-to-apple”.`,
        ),
      ],
    },
    { kind: "heading", level: 4, numbered: false, text: "Analysis #1: Total number of citations" },
    {
      kind: "paragraph",
      runs: [
        t("As shown in "),
        { text: "", tableRef: "nobel" },
        t(
          n === 1
            ? `, the paper co-authored by a Nobel laureate received ${round(average, 0)} citations, whereas my paper received ${myCitations} citations`
            : comparable
              ? `, the average number of citations received by these ${n} papers co-authored by Nobel laureates is ${round(average, 1)}, comparable to the ${myCitations} citations my paper received`
              : `, the average number of citations received by these ${n} papers co-authored by Nobel laureates is ${averageBelow(average, myCitations)}, whereas my paper received ${myCitations} citations`,
        ),
        ...inputCite(input, "nobel_citations_evidence", "the citation counts of the compared papers"),
        t("."),
        ...(myCitations > best
          ? n === 1
            ? [t(" In fact, the paper authored by a Nobel laureate listed in "), { text: "", tableRef: "nobel" }, t(" has fewer citations than mine.")]
            : [t(" In fact, none of the papers listed in "), { text: "", tableRef: "nobel" }, t(" authored by Nobel laureates had higher citations than mine.")]
          : []),
        t(
          ` This observation reinforces the conclusion that the significance of my scientific contributions – as measured by an objective score – is on par with that of Nobel laureates working in the field of ${field}.`,
        ),
      ],
    },
  ];

  if (myRcr !== null && myRcr > 1) {
    blocks.push({ kind: "heading", level: 4, numbered: false, text: "Analysis #2: Relative Citation Ratio (RCR)" });
    blocks.push({
      kind: "paragraph",
      runs: [
        t("As shown in "),
        { text: "", tableRef: "nobel" },
        t(
          averageRcr !== null && myRcr > averageRcr
            ? `, compared to the ${n === 1 ? "paper authored by a Nobel laureate" : "papers authored by Nobel laureates"}, my paper has higher citation impact than the average NIH-funded article published in the same field and year (i.e. its RCR is >1.0; iCite tool)`
            : `, like the ${n === 1 ? "paper authored by a Nobel laureate" : "papers authored by Nobel laureates"}, my paper has higher citation impact than the average NIH-funded article published in the same field and year (i.e. its RCR is >1.0; iCite tool)`,
        ),
        ...inputCite(input, "nobel_rcr_evidence", "the RCR values of the compared papers"),
        t("."),
        ...(averageRcr !== null && myRcr > averageRcr
          ? [
              t(
                n === 1
                  ? ` My paper\u2019s RCR of ${mine.row.values.rcr} is higher than the RCR of ${averageBelow(averageRcr, myRcr!, 2)} of the paper authored by a Nobel laureate.`
                  : ` My paper\u2019s RCR of ${mine.row.values.rcr} is higher than the average RCR of ${averageBelow(averageRcr, myRcr!, 2)} for the papers authored by Nobel laureates.`,
              ),
            ]
          : averageRcr !== null && myRcr * 1.15 >= averageRcr
            ? [
                t(
                  n === 1
                    ? ` My paper\u2019s RCR of ${mine.row.values.rcr} is comparable to the RCR of ${round(averageRcr, 2)} of the paper authored by a Nobel laureate.`
                    : ` My paper\u2019s RCR of ${mine.row.values.rcr} is comparable to the average RCR of ${round(averageRcr, 2)} for the papers authored by Nobel laureates.`,
                ),
              ]
            : []),
      ],
    });
  }

  blocks.push({
    kind: "table",
    table: {
      id: "nobel",
      caption: "Comparison of the citation profiles of the articles authored by me and Nobel laureates",
      headers: ["Author", "PMID", "Journal", "Citations", "RCR"],
      rows: [
        ...tableRows.map((entry) => [
          [t(entry.author, { bold: entry.me })],
          [t(entry.pmid || "—")],
          [t(entry.journal)],
          [t(String(entry.citations), { bold: entry.me })],
          [t(entry.rcr || "—", { bold: entry.me })],
        ]),
        [
          [t("Average (Nobel laureates)", { bold: true })],
          [t("")],
          [t("")],
          [t(round(average, 1), { bold: true })],
          [t(averageRcr === null ? "—" : round(averageRcr, 2), { bold: true })],
        ],
      ],
    },
  });

  blocks.push({
    kind: "figure",
    figure: {
      id: "nobel_chart",
      caption: `Comparative citations of ${n === 1 ? "a Nobel laureate\u2019s paper" : `${n} Nobel laureates\u2019 papers`} and my paper published in ${year}`,
      chart: {
        type: "nobel",
        bars: tableRows.map((entry) => ({
          // Chart labels use the plain name ("Avery Lindqvist"), as in the reference.
          label: entry.me ? plainName(entry.author) : entry.author,
          citations: entry.citations,
          rcr: num(entry.rcr),
          mine: entry.me,
        })),
      },
    },
  });

  return blocks;
}

// --- IV.B builder ---------------------------------------------------------------------------------------------------

export function majorSignificanceBlocks(input: DraftInput): DraftBlock[] {
  return [
    ...mediaCommentaryBlocks(input),
    ...citationHistoryBlocks(input),
    ...citedByOthersBlocks(input),
    ...expertLetterBlocks(input),
    ...journalSignificanceBlocks(input),
    ...reviewerCriteriaBlocks(input),
    ...selectiveRecognitionBlocks(input),
    ...rcrBlocks(input),
    ...influentialCitationBlocks(input),
    ...fcrBlocks(input),
    ...nobelComparisonBlocks(input),
  ];
}
