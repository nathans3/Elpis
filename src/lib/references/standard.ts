/**
 * Standard references: public documents that almost every petition cites
 * (USCIS Policy Manual passages, metric definitions, ...). Each is attached
 * ONCE as an exhibit (evidence tagged `ref:<id>`) and reused by every section
 * that quotes it.
 *
 * Every quote below is verbatim from the live source (checked by
 * tests/unit/standard-references.test.ts against saved copies of the pages).
 * "…" marks omitted text; "[P]" marks a changed letter, per legal convention.
 */

export interface StandardQuote {
  id: string;
  text: string;
  /** Phrases rendered in bold with "[emphasis added]". */
  emphasis: string[];
}

export interface StandardReference {
  id: string;
  /** Exhibit title in the exhibit list. */
  title: string;
  url: string;
  /** What the user should print to PDF. */
  printHint: string;
  quotes: StandardQuote[];
  /** Petition sections that cite it (shown in the reference library). */
  usedBy: string[];
}

export const STANDARD_REFERENCES: StandardReference[] = [
  {
    id: "uscis_pm_criterion5",
    title:
      "USCIS Policy Manual -- EB1A, Original scientific contributions of major significance in the field",
    url: "https://www.uscis.gov/policy-manual/volume-6-part-f-chapter-2",
    printHint:
      "Print Volume 6, Part F, Chapter 2 to PDF, including “Criterion 5” under “1. Initial Evidence of Extraordinary Ability”.",
    usedBy: ["Funded research (IV.A)", "Widely cited and implemented (IV.B)", "Nobel laureate comparison (IV.B)"],
    quotes: [
      {
        id: "funding_originality",
        text: "Evidence that the person’s work was funded, patented, or published, while potentially demonstrating the work’s originality, will not necessarily establish, on its own, that the work is of major significance to the field.",
        emphasis: ["funded", "published", "originality"],
      },
      {
        id: "widespread_commentary",
        text: "Criterion 5: The person’s original scientific, … contributions of major significance in the field.\n…\nAnalysis under this criterion focuses on whether the person’s original work constitutes major, significant contributions to the field.\n…\n[P]ublished research that has provoked widespread commentary on its importance from others working in the field, … may be probative of the significance of the person’s contributions to the field of endeavor.",
        emphasis: [],
      },
      {
        id: "highly_cited",
        text: "Criterion 5: The person’s original scientific, … contributions of major significance in the field.\n…\nAnalysis under this criterion focuses on whether the person’s original work constitutes major, significant contributions to the field.\n…\n[P]ublished research that has … been highly cited relative to others’ work in that field, may be probative of the significance of the person’s contributions to the field of endeavor.",
        emphasis: ["been highly cited relative to others’ work in that field"],
      },
    ],
  },
  {
    id: "uscis_pm_framework",
    title: "USCIS Policy Manual -- EB1A, Two-step evidentiary review and regulatory criteria",
    url: "https://www.uscis.gov/policy-manual/volume-6-part-f-chapter-2",
    printHint:
      "Print Volume 6, Part F, Chapter 2 to PDF (the same chapter as the other Policy Manual excerpts): the two-step review, Criterion 4 and Criterion 6, and “2. Final Merits Determination”.",
    usedBy: ["Cover letter", "Judging (II)", "Authorship (III)", "Part 2 Analysis"],
    quotes: [
      {
        id: "two_step",
        text: "Officers should use a two-step analysis to evaluate the evidence submitted with the petition to demonstrate eligibility for classification as a person with extraordinary ability.\n…\nThe evidence must be comprised of either a one-time achievement (that is, a major, internationally recognized award) or at least three of the ten regulatory criteria or be comparable to at least three of the ten regulatory criteria.",
        emphasis: ["at least three of the ten regulatory criteria"],
      },
      {
        id: "final_merits",
        text: "In the second step of the analysis, the officer should consider the petition in its entirety to determine eligibility according to the standard. To establish eligibility, the petition must demonstrate that the person has sustained national or international acclaim and that their achievements have been recognized in the field of expertise, indicating that the person is one of that small percentage who has risen to the very top of the field of endeavor. The officer applies a preponderance of the evidence standard when making this determination.",
        emphasis: ["in its entirety", "preponderance of the evidence standard"],
      },
      {
        id: "criterion4",
        text: "USCIS determines whether the person has acted as the judge of the work of others in the same or an allied field of specification. Examples of judging the work of others may include, but are not limited to: Peer reviewing for a scholarly journal, as evidenced by a request from the journal to the person to do the review, accompanied by proof that the review was actually completed;",
        emphasis: ["Peer reviewing for a scholarly journal"],
      },
      {
        id: "criterion6",
        text: "As defined in the academic arena, a scholarly article reports on original research, experimentation, or philosophical discourse. It is written by a researcher or expert in the field who is often affiliated with a college, university, or research institution. Scholarly articles are also generally peer reviewed by other experts in the field of specialization.",
        emphasis: ["reports on original research", "peer reviewed by other experts"],
      },
    ],
  },
  {
    id: "uscis_pm_final_merits",
    title: "USCIS Policy Manual -- EB1A, Final Merits Determination",
    url: "https://www.uscis.gov/policy-manual/volume-6-part-f-chapter-2",
    printHint:
      "Print Volume 6, Part F, Chapter 2 to PDF, including “2. Final Merits Determination”.",
    usedBy: [
      "Leading institutions (VI.A)",
      "Competitive funding (VI.B)",
      "Peer comparison (VI.G)",
    ],
    quotes: [
      {
        id: "us_leading_institution",
        text: "2. Final Merits Determination\n…\nThe following are examples of situations where evidence in the record may help officers evaluate the quality of the initial or comparable evidence and determine whether in a totality analysis that considers all of the evidence, the person is among the small percentage at the top of the field and has sustained national or international acclaim:\n…\nThe petitioner documents the person’s employment or research experience with leading institutions in the field (such as U.S. universities that have been recognized as having high or very high research activity by the Carnegie Classification of Institutions of Higher Education, … Such employment or experience can be a positive factor toward demonstrating that the person is among the small percentage at the top of the field;",
        emphasis: [
          "high or very high research activity",
          "among the small percentage at the top of the field",
        ],
      },
      {
        id: "us_employment_short",
        text: "The petitioner documents the person’s employment or research experience with leading institutions in the field (such as U.S. universities that have been recognized as having high or very high research activity by the Carnegie Classification of Institutions of Higher Education …). Such employment or experience can be a positive factor toward demonstrating that the person is among the small percentage at the top of the field.",
        emphasis: [
          "employment",
          "high or very high research activity",
          "among the small percentage at the top of the field",
        ],
      },
      {
        id: "foreign_leading_institution",
        text: "The petitioner documents the person’s employment or research experience with leading institutions in the field (such as … foreign universities with comparably high research activity, or a university that is highly regarded according to a widely recognized metric such as the QS World University Rankings). Such employment or experience can be a positive factor toward demonstrating that the person is among the small percentage at the top of the field;",
        emphasis: ["QS World University Rankings"],
      },
      {
        id: "competitive_grant",
        text: "2. Final Merits Determination\n…\nThe following are examples of situations where evidence in the record may help officers evaluate the quality of the initial or comparable evidence and determine whether in a totality analysis that considers all of the evidence, the person is among the small percentage at the top of the field and has sustained national or international acclaim:\n…\nThe record establishes that the person is named as an investigator, scientist, or researcher on a peer-reviewed and competitively-funded U.S. government grant or stipend for STEM research. This type of evidence can be a positive factor indicating a person is among the small percentage at the top of the person’s field.",
        emphasis: [
          "named as an investigator, scientist, or researcher",
          "competitively-funded U.S. government grant",
          "stipend",
        ],
      },
      {
        id: "h_index",
        text: "The petitioner provides evidence demonstrating that the total rate of citations to the person’s body of published work is high relative to others in the field, such as the person has a high h-index for the field. Depending on the field and the comparative data the petitioner provides, such evidence may indicate a person’s high overall standing for the purpose of demonstrating that the person is among the small percentage at the top of the field;",
        emphasis: [
          "total rate of citations",
          "high relative to others in the field",
          "a high h-index for the field",
          "among the small percentage at the top of the field",
        ],
      },
    ],
  },
  {
    id: "uscis_pm_niw",
    title: "USCIS Policy Manual, NIW",
    url: "https://www.uscis.gov/policy-manual/volume-6-part-f-chapter-5",
    printHint:
      "Print Volume 6, Part F, Chapter 5 to PDF, including the national interest waiver section (the three prongs).",
    usedBy: ["Prospective benefit (VII)"],
    quotes: [
      {
        id: "niw_prongs",
        text: "USCIS may grant a national interest waiver as a matter of discretion if the petitioner demonstrates eligibility by a preponderance of the evidence, based on the following three prongs:\n• The alien’s proposed endeavor has both substantial merit and national importance;\n• The alien is well positioned to advance the proposed endeavor; and\n• On balance, it would be beneficial to the United States to waive the job offer and thus the permanent labor certification requirements.",
        emphasis: [],
      },
    ],
  },
];

// Metrics definitions (Phase C) -----------------------------------------------

STANDARD_REFERENCES.push(
  {
    id: "rcr_method",
    title:
      "Hutchins BI, et al. Relative Citation Ratio (RCR): A New Metric That Uses Citation Rates to Measure Influence at the Article Level. PLoS Biol. 2016;14(9):e1002541",
    url: "https://doi.org/10.1371/journal.pbio.1002541",
    printHint: "Print the article (open access) to PDF.",
    usedBy: ["Relative Citation Ratio (IV.B)", "Nobel laureate comparison (IV.B)"],
    quotes: [
      {
        id: "rcr_definition",
        text: "We describe here an improved method to quantify the influence of a research article by making novel use of its co-citation network to field-normalize the number of citations it has received. Article citation rates are divided by an expected citation rate that is derived from performance of articles in the same field and benchmarked to a peer comparison group. \u2026 for any given FCR, the average RCR equals 1.0. \u2026 We selected R01-funded papers as our benchmark set",
        emphasis: ["quantify the influence of a research article", "the average RCR equals 1.0"],
      },
    ],
  },
  {
    id: "semantic_scholar_influential",
    title: "About \u2018Highly Influential Citations\u2019 (Semantic Scholar FAQ)",
    url: "https://www.semanticscholar.org/faq",
    printHint: "Print the Semantic Scholar FAQ entry “What are Highly Influential Citations?” to PDF.",
    usedBy: ["Highly Influential Citations (IV.B)"],
    quotes: [
      {
        id: "influential_definition",
        text: "Semantic Scholar identifies citations where the cited publication has a significant impact on the citing publication, making it easier to understand how publications build upon and relate to each other. Influential citations are determined utilizing a machine-learning model analyzing a number of factors including the number of citations to a publication, and the surrounding context for each.",
        emphasis: ["significant impact", "Influential citations"],
      },
    ],
  },
);

// Part 2 sources (Phase D) -------------------------------------------------------

STANDARD_REFERENCES.push(
  {
    id: "hirsch_2005",
    title:
      "Hirsch JE. An index to quantify an individual\u2019s scientific research output. Proc Natl Acad Sci U S A. 2005;102(46):16569-72",
    url: "https://pmc.ncbi.nlm.nih.gov/articles/PMC1283832/",
    printHint: "Print the article (free at PubMed Central, PMC1283832) to PDF.",
    usedBy: ["h-index comparison (VI.G)"],
    quotes: [
      { id: "broad_impact", text: "the proposed h index measures the broad impact of an individual\u2019s work", emphasis: ["broad impact"] },
      {
        id: "yardstick",
        text: "an easily computable index, h, which gives an estimate of the importance, significance, and broad impact of a scientist\u2019s cumulative research contributions. I suggest that this index may provide a useful yardstick with which to compare, in an unbiased way, different individuals competing for the same resource when an important evaluation criterion is scientific achievement.",
        emphasis: ["importance, significance, and broad impact"],
      },
      {
        id: "comparable",
        text: "two individuals with similar [h-index values] are comparable in terms of their overall scientific impact, even if their total number of papers or their total number of citations is very different",
        emphasis: ["comparable in terms of their overall scientific impact"],
      },
    ],
  },
  {
    id: "vavrycuk_2018",
    title: "Vavry\u010duk V. Fair ranking of researchers and research teams. PLoS One. 2018;13(4):e0195509",
    url: "https://doi.org/10.1371/journal.pone.0195509",
    printHint: "Print the article (open access) to PDF.",
    usedBy: ["Peer comparison (VI.G)"],
    quotes: [
      {
        id: "three_numbers",
        text: "The simplest way how to measure the quality of scientists is to evaluate the following three integer numbers: the number of published papers, the number of citations, and the h-index introduced by Hirsch",
        emphasis: ["measure the quality of scientists"],
      },
    ],
  },
  {
    id: "bornmann_marx_2013",
    title:
      "Bornmann L, Marx W. How good is research really? Measuring the citation impact of publications with percentiles increases correct assessments and fair comparisons. EMBO Rep. 2013;14(3):226-30",
    url: "https://doi.org/10.1038/embor.2013.9",
    printHint: "Print the article (free at PubMed Central, PMC3589094) to PDF.",
    usedBy: ["Beamplot / citation percentiles (VI.E)"],
    quotes: [
      {
        id: "percentile",
        text: "The percentile of a publication is its relative position within the reference set\u2014the higher the percentile rank, the more citations it has received compared with publications in the same subject category and publication year. For example, a value of 90 means that the publication in question is among the 10% most cited publications; the other 90% have achieved fewer citations. A value of 50 indicates the median and therefore an average impact.",
        emphasis: [],
      },
    ],
  },
  {
    id: "google_scholar_metrics",
    title: "Google Scholar Metrics (About)",
    url: "https://scholar.google.com/intl/en/scholar/metrics.html",
    printHint: "Print the Google Scholar Metrics help page to PDF.",
    usedBy: ["Google Scholar journal ranks (VI.D, VI.F)"],
    quotes: [
      {
        id: "about",
        text: "Google Scholar Metrics provide an easy way for authors to quickly gauge the visibility and influence of recent articles in scholarly publications.",
        emphasis: [],
      },
    ],
  },
);

/**
 * Regulatory clauses quoted in the petition's first-person, bracketed form
 * (8 C.F.R. § 204.5(h)(3)). Accepted by the grounding check like a verified quote.
 */
export const REGULATION_CLAUSES = {
  authorship: "[e]vidence of my authorship of scholarly articles",
  judging: "[e]vidence of my participation, …, as a judge of the work of others…",
  judgingIndividually:
    "[e]vidence of my participation, … individually, … as a judge of the work of others…",
} as const;

/**
 * Short fixed phrases the templates print in quotation marks that are not
 * evidence quotations (Dimensions' acclaim labels, a figure of speech).
 */
export const TEMPLATE_PHRASES = [
  "extremely highly cited",
  "highly cited",
  "apple-to-apple",
  "preponderance of the evidence standard",
  "alien of extraordinary ability",
];

export function standardReferenceTag(id: string): string {
  return `ref:${id}`;
}

/**
 * Exhibits that can back a quote from this reference: the PDF attached for
 * it, or for any other reference printed from the same page (the Policy
 * Manual chapter is one document, attached once).
 */
export function standardEvidenceIds(
  evidence: { id: string; deletedAt: string | null; criterionKeys: string[] }[],
  referenceId: string,
): string[] {
  const reference = getStandardReference(referenceId);
  const samePage = STANDARD_REFERENCES.filter((entry) => entry.id === referenceId || (reference && entry.url === reference.url));
  const tags = samePage.map((entry) => standardReferenceTag(entry.id));
  const active = evidence.filter((item) => item.deletedAt === null);
  const own = active.filter((item) => item.criterionKeys.includes(standardReferenceTag(referenceId)));

  return (own.length > 0 ? own : active.filter((item) => tags.some((tag) => item.criterionKeys.includes(tag)))).map((item) => item.id);
}

export function getStandardReference(id: string): StandardReference | undefined {
  return STANDARD_REFERENCES.find((reference) => reference.id === id);
}

export function getStandardQuote(
  referenceId: string,
  quoteId: string,
): StandardQuote | undefined {
  return getStandardReference(referenceId)?.quotes.find((quote) => quote.id === quoteId);
}

/** All texts the grounding check accepts without a user-registered quote. */
export function approvedStandardTexts(): string[] {
  return [
    ...STANDARD_REFERENCES.flatMap((reference) => reference.quotes.map((quote) => quote.text)),
    ...Object.values(REGULATION_CLAUSES),
    ...TEMPLATE_PHRASES,
  ];
}
