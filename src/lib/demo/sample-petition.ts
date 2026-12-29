import type { EvidenceItem, EvidenceRow } from "@/lib/types";
import { planProfiles } from "@/lib/records/profiles";
import { institutionKey } from "@/lib/pipeline/affiliation";
import { normalizeText } from "@/lib/pipeline/text";
import { normalizeJournalName } from "@/lib/research/journals";
import { standardReferenceTag } from "@/lib/references/standard";

// Minimal builders (the same shape the app stores).
function evidence(overrides: Partial<EvidenceItem> & { id: string }): EvidenceItem {
  return {
    petitionId: "pet-1",
    title: "Evidence",
    orderIndex: 0,
    source: "user_upload",
    storagePath: "pet-1/x.pdf",
    mimeType: "application/pdf",
    byteSize: 1024,
    checksum: "abc",
    extractionDate: null,
    verificationStatus: "verified",
    scanClean: true,
    criterionKeys: [],
    researchMeta: null,
    deletedAt: null,
    ...overrides,
  };
}

function row(overrides: Partial<EvidenceRow> & { id: string }): EvidenceRow {
  return {
    petitionId: "pet-1",
    criterionKey: "judging",
    tableKey: "manuscript_reviews",
    rowIndex: 0,
    values: {},
    evidenceItemIds: [],
    ...overrides,
  };
}

/**
 * A full-size sample petition for a fictional researcher, built to the scale
 * of a complete EB-1A letter (15 publications, 21 reviews in 13 journals, two
 * editorial boards, a prior USCIS decision, media coverage, 25 citing works,
 * metrics for every paper, 10 Nobel papers, 10 peers, NIW).
 * Every name, number and quotation here is invented (fictional) data, stored the way
 * the app stores it (same tables, fields and verification flags). Quotations
 * are marked verified as if checked against their PDFs.
 *
 * Evidence is deliberately uploaded in a scrambled order, so the letter's
 * exhibit numbering (order of first citation) is exercised.
 */

const items: EvidenceItem[] = [];

/** Register an evidence PDF; upload order is scrambled on purpose (see `scramble`). */
function ev(id: string, title: string, tags: string[] = []): string {
  items.push(evidence({ id, title, orderIndex: 0, criterionKeys: tags, storagePath: `pet/${id}.pdf` }));

  return id;
}

let rowCounter = 0;
const rows: EvidenceRow[] = [];

function add(criterionKey: string, tableKey: string, values: Record<string, string>, evidenceItemIds: string[] = [], id?: string): EvidenceRow {
  const r = row({
    id: id ?? `r${(rowCounter += 1)}`,
    criterionKey,
    tableKey,
    rowIndex: rows.filter((x) => x.tableKey === tableKey).length,
    values,
    evidenceItemIds,
  });
  rows.push(r);

  return r;
}

const verified = (field: string, text: string, emphasis = ""): Record<string, string> => ({
  [field]: text,
  [`${field}_verification`]: "verified",
  ...(emphasis ? { [`${field.replace(/_quote$/, "")}_emphasis`]: emphasis } : {}),
});

// --- Your record: profile & documents ------------------------------------------------

export const NAME = "Dr. Avery Lindqvist, Ph.D.";
export const EMPLOYER = "University of Michigan";

/** Placeholder logo images (storage paths); tests supply the image bytes. */
export const LOGOS = {
  uscis: `pet/figures/${"1".repeat(64)}.png`,
  journal: `pet/figures/${"2".repeat(64)}.png`,
  outlet: `pet/figures/${"3".repeat(64)}.png`,
  funder: `pet/figures/${"4".repeat(64)}.png`,
  employer: `pet/figures/${"5".repeat(64)}.png`,
};

const records: Record<string, string> = {
  full_name: NAME,
  address_line1: "1200 Example Avenue",
  address_line2: "Ann Arbor, MI 48100",
  phone: "+1 555-010-0000",
  email: "avery@example.org",
  field_of_expertise: "cell and molecular biology",
  employer: EMPLOYER,
  job_title: "Postdoctoral Scholar",
  employment_letter_title: "Postdoctoral Scholar appointment letter",
  employment_letter: ev("employment", "Employment letter"),
  degree: "Ph.D.",
  degree_field: "Cell Biology",
  degree_university: "Northern Example University",
  degree_country: "Sweden",
  degree_certificate: ev("degree", "Ph.D. certificate"),
  cv: ev("cv", "Curriculum vitae"),
  has_recommendation_letters: "yes",
  prior_decision: ev("decision", "Prior I-140 decision"),
  prior_officer_id: "XM0000",
  uscis_logo: LOGOS.uscis,
  letter_date: "2026-09-16",
  uscis_address: "USCIS\nAttn: Premium I-140 (Box 21500)\n2108 E. Elliot Rd.\nTempe, AZ 85284-1806",
};

// --- Standard references (attached once in the reference library) ---------------------

for (const ref of [
  "uscis_pm_criterion5",
  "uscis_pm_final_merits",
  "uscis_pm_niw",
  "rcr_method",
  "semantic_scholar_influential",
  "hirsch_2005",
  "vavrycuk_2018",
  "bornmann_marx_2013",
  "google_scholar_metrics",
]) {
  ev(`ref-${ref}`, `Reference: ${ref}`, [standardReferenceTag(ref)]);
}

// --- Publications (15) ------------------------------------------------------------------

const PUBS: [string, string, string, string][] = [
  // year, journal, title, pmid
  ["2008", "Microbiology", "A cell wall enzyme shapes biofilm structure in soil bacteria", "18000001"],
  ["2009", "Chemotherapy", "Membrane transport limits uptake of a candidate antifungal", "18000002"],
  ["2010", "Antimicrobial agents and chemotherapy", "A transporter family that modulates drug tolerance in yeast", "18000003"],
  ["2012", "PLoS One", "Cytoskeletal tension guides nuclear positioning in migrating cells", "18000004"],
  ["2012", "PLoS One", "Chromatin compaction varies across developmental stages in zebrafish", "18000005"],
  ["2012", "Science Signaling", "A phosphorylation relay coordinates polarity in epithelial cells", "18000006"],
  ["2013", "Autophagy", "Mitophagy protects heart muscle cells from oxidative stress", "18000007"],
  ["2016", "eLIFE", "Lysosomal signaling controls stem cell quiescence in the intestine", "18000008"],
  ["2017", "Science Signaling", "A phosphatase sets the threshold for growth factor signaling", "18000009"],
  ["2017", "Journal of Immunology", "Macrophage metabolism shapes tissue repair after injury", "18000010"],
  ["2020", "Current opinion in immunology", "Metabolic control of tissue-resident immune cells", "18000011"],
  ["2021", "Cell Reports", "Mitochondrial fission regulates aging in muscle stem cells", "18000012"],
  ["2021", "Nature communications", "Live-cell reporters reveal when cells repair broken chromosomes", "18000013"],
  ["2022", "Journal of Immunology", "An enhancer element controls the macrophage response to injury", "18000014"],
  ["2023", "Journal of Experimental Medicine", "Metabolic rewiring of fibroblasts drives tissue scarring", "18000015"],
];

const pubIds = PUBS.map(([year, journal, title, pmid], index) => {
  const id = `p${index + 1}`;
  add("authorship", "publications", { year, journal, title, pmid }, [ev(`pub${index + 1}`, `Publication #${index + 1} - ${journal}, ${year}`)], id);

  return id;
});

// Author positions and U.S. collaborators (I.B), from PubMed in the app.
pubIds.forEach((id, index) => {
  add("authorship", "publication_authors", { pub_row_id: id, author: NAME, position: index % 3 === 0 ? "1" : "2", is_client: "yes" });
});
[
  ["p12", "Department of Molecular and Integrative Physiology, University of Michigan"],
  ["p13", "Life Sciences Institute, University of Michigan"],
  ["p14", "Fred Hutchinson Cancer Center"],
  ["p15", "Rogel Cancer Center, University of Michigan"],
].forEach(([pub, affiliation], i) => {
  add("authorship", "publication_authors", { pub_row_id: pub!, author: `Collaborator ${i + 1}`, position: "3", affiliation: affiliation!, country: "USA" });
});

// Funding acknowledged on the papers (IV.A4).
add("authorship", "publication_grants", { pub_row_id: "p12", grant_no: "R01 AI000001", agency: "National Institutes of Health", country: "USA" });
add("authorship", "publication_grants", { pub_row_id: "p15", grant_no: "R01 AI000002", agency: "National Institute of Allergy and Infectious Diseases", country: "USA" });

// --- Presentations (III.B) ------------------------------------------------------------------

add(
  "authorship",
  "presentations",
  {
    year: "2019",
    conference: "Great Lakes Cell Biology Symposium",
    venue: "Example Convention Center, Chicago, IL",
    presentation_type: "poster",
    abstract_title: "Mitochondrial fission sets the pace of muscle stem cell aging",
    award: "the Young Investigator Award finalist",
    ...verified("award_quote", "in recognition of outstanding research by an early-career scientist", "outstanding research"),
  },
  [ev("poster", "Poster and award, 2019")],
);

// --- Manuscript reviews (21 in 13 journals) -----------------------------------------------------

const REVIEWS: [string, string][] = [
  ["2020", "PeerJ"], ["2020", "PeerJ"], ["2020", "Scientific Reports"],
  ["2021", "Archives of Microbiology"], ["2021", "BMC Microbiology"], ["2021", "Cancers"], ["2021", "Immuno"],
  ["2021", "Frontiers in Molecular Biosciences"], ["2022", "International Journal of Molecular Sciences"],
  ["2022", "Archives of Microbiology"], ["2022", "Archives of Microbiology"], ["2022", "Immuno"], ["2022", "Cells"],
  ["2022", "Frontiers in Immunology"], ["2022", "Molecules"], ["2023", "International Journal of Molecular Sciences"],
  ["2023", "Cancers"], ["2023", "Immuno"], ["2024", "Cells"], ["2024", "Current Oncology"], ["2024", "Viruses"],
];
REVIEWS.forEach(([year, journal], index) => {
  add("judging", "manuscript_reviews", { year, journal, manuscript_title: `Cellular stress responses in an animal model (manuscript ${index + 1})` }, [
    ev(`rev${index + 1}`, `${journal}, Manuscript Review, ${year}`),
  ]);
});

// --- Editorial boards (II.B) ---------------------------------------------------------------------

add("judging", "editorial_boards", { journal: "Journal of Example Cell Biology", role: "Editorial Board" }, [ev("board1", "Editorial Board appointment")]);
add("judging", "editorial_boards", { journal: "Example Reports in Molecular Medicine", role: "Editorial Review Board" }, [ev("board2", "Editorial Review Board appointment")]);

// --- Prior USCIS findings (II.C, III.C, IV.A3) ---------------------------------------------------------

const finding = (criterion: string, kind: string, text: string, emphasis = "") =>
  add("records", "prior_findings", { criterion, kind, ...verified("quote", text), ...(emphasis ? { emphasis } : {}) });
finding("judging", "meets_criterion", "The beneficiary has reviewed manuscripts for several scientific journals. The evidence submitted satisfies this criterion");
finding("authorship", "meets_criterion", "The beneficiary has written scholarly articles that appeared in professional journals. The evidence submitted satisfies this criterion.");
finding("original_contributions", "publication_originality", "Publication in a peer-reviewed journal may show that the research is original");
finding("original_contributions", "letters_novelty", "The letters speak highly of the beneficiary’s research. … the letters describe the novelty of the beneficiary’s work", "novelty");
finding(
  "original_contributions",
  "acceptance_originality",
  "Before a journal or a funding agency accepts research for publication or support, the work must add new and useful knowledge to its field.",
  "journal | publication",
);

// --- Quotes registry --------------------------------------------------------------------------------

function quote(subjectType: string, subject: string, kind: string, text: string, source: string, emphasis = ""): void {
  const key =
    subjectType === "journal" ? normalizeJournalName(subject) : subjectType === "other" ? subject.toLowerCase().replace(/\W+/g, "") : normalizeText(subject);
  add("records", "quotes", { subject_type: subjectType, subject, subject_key: key, kind, quote: text, emphasis, source_evidence: source, verification: "verified" });
}

quote("journal", "Journal of Example Cell Biology", "about", "a peer-reviewed, open access journal that publishes original research on how cells grow, divide and respond to stress", ev("about-jecb", "About Journal of Example Cell Biology"));
quote("journal", "Example Reports in Molecular Medicine", "about", "an open access, peer-reviewed journal that focuses on molecular approaches to understanding and treating disease", ev("about-ermm", "About Example Reports in Molecular Medicine"));

const ORIGINALITY: [string, string, string][] = [
  ["Journal of Experimental Medicine", "Journal of Experimental Medicine (JEM) is a broad journal that publishes papers providing novel conceptual insight … interested in original findings", "novel | original"],
  ["Microbiology", "Microbiology publishes high-quality original research and reviews on bacteria, fungi, yeast, protists …", "original"],
  ["PLoS One", "PLOS ONE welcomes original research submissions from the natural sciences …", "original"],
  ["Chemotherapy", "Consideration for publication is based on the article’s originality, novelty, and scientific soundness, and the appropriateness of its analysis", "originality | novelty"],
  ["Science Signaling", "Science Signaling publishes original Research Articles and Research Resources", "original"],
];
ORIGINALITY.forEach(([journal, text, emphasis], i) => quote("journal", journal, "originality", text, ev(`orig${i + 1}`, `About ${journal} (originality)`), emphasis));

const SIGNIFICANCE: [string, string, string][] = [
  ["Nature communications", "Nature Communications is an open access, multidisciplinary journal dedicated to publishing high-quality research in all areas … advances of significance to specialists within each field.", "high-quality | advances of significance"],
  ["Science Signaling", "Papers are selected for publication in Science Signaling on the basis of their importance and broad interest to scientists engaged in the general area of cellular regulation", "importance"],
  ["Chemotherapy", "They must describe significant and original observations.", "significant"],
  ["Cell Reports", "Cell Reports publishes high-quality research across the life sciences", "high-quality"],
  ["Journal of Experimental Medicine", "Articles present comprehensive studies providing novel and significant insight.", "novel and significant insight"],
];
SIGNIFICANCE.forEach(([journal, text, emphasis], i) => quote("journal", journal, "significance", text, ev(`sig${i + 1}`, `About ${journal} (significance)`), emphasis));

quote("publisher", "MDPI", "reviewer_criteria", "The criteria for selection of reviewers include: … having made a significant contribution to the field", ev("mdpi-criteria", "MDPI reviewer selection criteria"), "significant contribution to the field");
quote("journal", "Archives of Microbiology", "expert_review", "All manuscripts are reviewed by experts in the field", ev("archmicro-review", "Archives of Microbiology peer review policy"), "experts in the field");

// --- Media (IV.A1, IV.B1) -------------------------------------------------------------------------------

add(
  "records",
  "media_coverage",
  {
    pub_row_id: "p13",
    outlet: "EurekAlert!",
    headline: "Glowing reporters show cells repairing broken chromosomes in real time",
    ...verified("novelty_quote", "The scientists built a novel fluorescent reporter that lights up when a cell repairs its DNA", "novel"),
    ...verified("acclaim_quote", "… could change how researchers test the safety of new drugs"),
    ...verified("readership_quote", "More than 100 news releases are added daily to EurekAlert!"),
    outlet_logo: LOGOS.outlet,
    readership_evidence: ev("about-eurekalert", "About EurekAlert!"),
    featured: "yes",
  },
  [ev("news1", "EurekAlert! news article")],
);
add("records", "media_coverage", { pub_row_id: "p13", outlet: "ScienceDaily", headline: "Reporters light up DNA repair in living cells", ...verified("acclaim_quote", "… a powerful new tool for studying DNA repair") }, [ev("news2", "ScienceDaily news article")]);
add("records", "media_coverage", { pub_row_id: "p13", outlet: "Phys.org", headline: "A live view of chromosome repair", ...verified("acclaim_quote", "… could help make cancer therapies safer") }, [ev("news3", "Phys.org news article")]);
// Nine more outlets (a full media table); one more featured example.
[
  ["Genetic Engineering & Biotechnology News", "A new reporter shows when cells mend broken chromosomes"],
  ["The Scientist", "Zebrafish reporters reveal how cells repair DNA"],
  ["Technology Networks", "Glowing reporters: a new window into DNA repair"],
  ["Bioengineer.org", "Fluorescent reporters track chromosome repair"],
  ["Mirage News", "New tool shows DNA repair in living animals"],
  ["Labroots", "Reporters that catch cells repairing DNA"],
  ["Drug Target Review", "Live reporters measure DNA repair in tissues"],
  ["News-Medical", "DNA repair reporters could improve drug safety testing"],
  ["Medical Xpress", "Researchers develop reporters for chromosome repair"],
].forEach(([outlet, headline], i) => {
  add(
    "records",
    "media_coverage",
    {
      pub_row_id: "p13",
      outlet: outlet!,
      headline: headline!,
      ...verified("acclaim_quote", `… a significant step toward safer medicines (report ${i + 1})`),
      ...(i === 0
        ? {
            ...verified("readership_quote", "GEN reaches more than 250,000 life science professionals"),
            readership_evidence: ev("about-gen", "About Genetic Engineering & Biotechnology News"),
            featured: "yes",
            ...verified("excerpt", "The approach could make it possible to follow DNA repair with unprecedented precision", "unprecedented precision"),
          }
        : {}),
    },
    [ev(`news${i + 4}`, `${outlet} news article`)],
  );
});
add("records", "media_summaries", { pub_row_id: "p13", outlet_count: "12" }, [ev("altmetric13", "Altmetric news list (Nature communications)")]);
add("records", "media_summaries", { pub_row_id: "p8", outlet_count: "2" }, [ev("altmetric8", "Altmetric news list (eLIFE)")]);

// --- IV.B3 citing works (25) ----------------------------------------------------------------------------

const COUNTRIES = ["Norwegian", "Italian", "French", "American", "German", "Japanese", "Chinese", "Canadian", "British", "Spanish"];
for (let i = 0; i < 25; i += 1) {
  add(
    "major_significance",
    "citing_works",
    {
      pub_row_id: pubIds[i % pubIds.length]!,
      commentary: `${COUNTRIES[i % COUNTRIES.length]} researchers used my research findings to support their experimental results`,
      ...(i < 5 ? verified("excerpt", `as previously described by Lindqvist et al. (example ${i + 1})`) : {}),
    },
    [ev(`citing${i + 1}`, `Citing article ${i + 1}`)],
  );
}

// --- IV.B6 selective recognition ----------------------------------------------------------------------------

add("major_significance", "selective_recognitions", {
  pub_row_id: "p4",
  keyword: "cell migration and mechanotransduction",
  results_count: "2917",
  search_evidence: ev("pubmed-search", "PubMed search results"),
  authors: "R. T. Alvarez et al.",
  selected_count: "84",
  ...verified("quote", "The aim of this review is to give an expert perspective on the most influential recent studies of cell mechanics", "expert perspective"),
  highlight_evidence: ev("review-paper", "Alvarez et al. review"),
});

// --- Metrics for every paper (IV.B7, B8, B11, B12, VI.E) ------------------------------------------------------

const METRICS: [number, number, number, number, string, number | null][] = [
  // rcr, citations, influential, fcr, acclaim, beamplot percentile
  [1.24, 40, 1, 3.1, "highly cited", 72],
  [0.6, 12, 0, 0.9, "", null],
  [1.67, 62, 2, 5.16, "extremely highly cited", 88],
  [1.09, 35, 1, 2.2, "highly cited", 65],
  [0.8, 20, 0, 1.4, "", null],
  [0.95, 30, 0, 1.6, "", null],
  [0.7, 18, 0, 1.2, "", null],
  [1.28, 41, 3, 5.84, "extremely highly cited", 85],
  [0.9, 22, 0, 1.5, "", null],
  [0.5, 10, 0, 0.8, "", null],
  [0.85, 15, 1, 1.9, "", null],
  [3.14, 95, 4, 7.2, "extremely highly cited", 91],
  [1.1, 30, 2, 2.86, "highly cited", 80],
  [0.6, 8, 0, 1.0, "", null],
  [0.9, 6, 0, 1.3, "", null],
];
METRICS.forEach(([rcr, citations, influential, fcr, acclaim, percentile], i) => {
  add("authorship", "publication_metrics", {
    pub_row_id: pubIds[i]!,
    rcr: rcr.toFixed(2),
    citations: String(citations),
    influential: String(influential),
    fcr: String(fcr),
    fcr_evidence: ev(`fcr${i + 1}`, `Dimensions page, publication #${i + 1}`),
    ...(acclaim ? { fcr_acclaim: acclaim } : {}),
    ...(percentile !== null ? { beamplot_percentile: String(percentile) } : {}),
  });
});


// --- IV.B12 Nobel comparison (10 laureate papers from 2010) ---------------------------------------------------

const LAUREATES = ["Laureate One", "Laureate Two", "Laureate Three", "Laureate Four", "Laureate Five", "Laureate Six", "Laureate Seven", "Laureate Eight", "Laureate Nine", "Laureate Ten"];
LAUREATES.forEach((laureate, i) => {
  add("major_significance", "nobel_papers", { laureate, pmid: String(20000001 + i), journal: "Example Journal", citations: String(58 - i * 4), rcr: (1.5 - i * 0.1).toFixed(2) });
});

// --- VI.G peers (5 U.S., 5 international) ---------------------------------------------------------------------------

const PEERS: [string, string, string, string, number, number, number][] = [
  ["Dr. Peer One", "Assistant Professor", "Dartmouth College", "USA", 22, 310, 10],
  ["Dr. Peer Two", "Assistant Professor", "Harvard University", "USA", 12, 250, 8],
  ["Dr. Peer Three", "Assistant Professor", "Columbia University", "USA", 20, 380, 9],
  ["Dr. Peer Four", "Assistant Professor", "Cornell University", "USA", 14, 300, 9],
  ["Dr. Peer Five", "Professor", "Brown University", "USA", 18, 340, 10],
  ["Dr. Peer Six", "Professor", "The University of Queensland", "Australia", 9, 120, 6],
  ["Dr. Peer Seven", "Professor", "The University of Edinburgh", "UK", 13, 260, 8],
  ["Dr. Peer Eight", "Assistant Professor", "University of Toronto", "Canada", 11, 200, 7],
  ["Dr. Peer Nine", "Assistant Professor", "University of Geneva", "Switzerland", 10, 180, 7],
  ["Dr. Peer Ten", "Professor", "University of Tokyo", "Japan", 16, 290, 9],
];
PEERS.forEach(([name, title, institution, country, papers, citations, h]) => {
  add("top_of_field", "peers", { name, title, institution, country, papers: String(papers), citations: String(citations), h_index: String(h) });
});

// --- Journal rankings (Scimago) for published and reviewed journals --------------------------------------------------

const RANKINGS: [string, string, number, number][] = [
  ["Journal of Experimental Medicine", "Medicine", 56, 7445],
  ["Nature communications", "Chemistry", 17, 1017],
  ["eLIFE", "Medicine", 135, 7445],
  ["Current opinion in immunology", "Medicine", 231, 7445],
  ["Cell Reports", "Biochemistry, Genetics and Molecular Biology", 75, 2170],
  ["Autophagy", "Biochemistry, Genetics and Molecular Biology", 83, 2170],
  ["Science Signaling", "Biochemistry", 31, 448],
  ["Antimicrobial agents and chemotherapy", "Pharmacology, Toxicology and Pharmaceutics", 65, 729],
  ["Journal of Immunology", "Medicine", 656, 7445],
  ["PLoS One", "Multidisciplinary", 19, 175],
  ["Microbiology", "Microbiology", 40, 150],
  ["Chemotherapy", "Pharmacology", 120, 400],
  ["International Journal of Molecular Sciences", "Spectroscopy", 4, 78],
  ["Frontiers in Immunology", "Medicine", 469, 7445],
  ["Scientific Reports", "Multidisciplinary", 15, 175],
  ["Cancers", "Medicine", 815, 7445],
  ["Cells", "Biochemistry, Genetics and Molecular Biology (miscellaneous)", 43, 304],
  ["Viruses", "Medicine", 1192, 7445],
  ["Frontiers in Molecular Biosciences", "Biochemistry", 83, 448],
  ["BMC Microbiology", "Medicine", 1505, 7445],
  ["PeerJ", "Agricultural and Biological Sciences (miscellaneous)", 81, 382],
  ["Molecules", "Pharmaceutical Science", 45, 190],
  ["Current Oncology", "Medicine", 1909, 7445],
  ["Archives of Microbiology", "Microbiology", 70, 150],
  ["Immuno", "Immunology", 120, 240],
];
RANKINGS.forEach(([journal, category, rank, total], i) => {
  add(
    "authorship",
    "journal_rankings",
    { journal, journal_key: normalizeJournalName(journal), category, year: "2024", rank: String(rank), total: String(total), status: "confirmed" },
    [ev(`sjr${i + 1}`, `Scimago ranking: ${journal}`)],
  );
});

// --- Shared profiles (created by the pipeline in the app), plus what the user adds ------------------------------------------

const JOURNAL_EXTRAS: Record<string, Record<string, string>> = {
  [normalizeJournalName("Journal of Example Cell Biology")]: { logo: LOGOS.journal },
  autophagy: { acceptance_rate: "31", acceptance_evidence: ev("acc-autophagy", "Autophagy acceptance rate") },
  [normalizeJournalName("PLoS One")]: { acceptance_rate: "47.9", acceptance_from_rejection: "yes", acceptance_evidence: ev("acc-plos", "PLOS ONE journal information") },
  [normalizeJournalName("Cell Reports")]: { gs_category: "Cell Biology", gs_rank: "2", gs_evidence: ev("gs-cellrep", "Google Scholar: Cell Biology") },
  [normalizeJournalName("Nature communications")]: { gs_category: "Life Sciences & Earth Sciences", gs_rank: "3", gs_evidence: ev("gs-natcomm", "Google Scholar: Life Sciences") },
  [normalizeJournalName("Journal of Experimental Medicine")]: { gs_category: "Immunology", gs_rank: "6", gs_evidence: ev("gs-jem", "Google Scholar: Immunology") },
  [normalizeJournalName("Frontiers in Immunology")]: { gs_category: "Immunology", gs_rank: "1", gs_evidence: ev("gs-frontimm", "Google Scholar: Immunology (reviewed)") },
  [normalizeJournalName("Viruses")]: { gs_category: "Virology", gs_rank: "2", gs_evidence: ev("gs-viruses", "Google Scholar: Virology") },
};
const MDPI = ["International Journal of Molecular Sciences", "Cancers", "Cells", "Viruses", "Molecules", "Current Oncology", "Immuno"].map(normalizeJournalName);
const INSTITUTION_EXTRAS: Record<string, Record<string, string>> = {
  [institutionKey(EMPLOYER)]: { country: "USA", carnegie: "Very High Research Activity", carnegie_evidence: ev("carnegie-umich", "Carnegie Classification: University of Michigan"), logo: LOGOS.employer },
};
PEERS.forEach(([, , institution, country], i) => {
  INSTITUTION_EXTRAS[institutionKey(institution)] =
    country === "USA"
      ? { country, carnegie: "Very High Research Activity", carnegie_evidence: ev(`carnegie-peer${i + 1}`, `Carnegie Classification: ${institution}`) }
      : { country, world_ranking: `#${20 + i} (QS World University Ranking)`, ranking_evidence: ev(`qs-peer${i + 1}`, `QS ranking: ${institution}`) };
});

/** Run the app's profile planner (twice: publishers come from journal profiles), then add user fields. */
function applyProfiles(): void {
  for (let pass = 0; pass < 2; pass += 1) {
    const plan = planProfiles({ rows, employer: EMPLOYER });

    for (const write of plan.writes) {
      const key = write.values.journal_key ?? write.values.publisher_key ?? write.values.institution_key ?? "";
      const extras =
        write.tableKey === "journal_profiles"
          ? { ...(JOURNAL_EXTRAS[key] ?? {}), ...(MDPI.includes(key) ? { publisher: "MDPI" } : {}) }
          : write.tableKey === "institutions"
            ? INSTITUTION_EXTRAS[key] ?? {}
            : {};
      const existing = write.rowId ? rows.find((r) => r.id === write.rowId) : undefined;

      if (existing) {
        existing.values = { ...existing.values, ...write.values, ...extras };
      } else {
        add("records", write.tableKey, { ...write.values, ...extras });
      }
    }
  }
}
applyProfiles();

// --- Section inputs ------------------------------------------------------------------------------------------------------

const inputs: Record<string, Record<string, string>> = {
  records,
  continued_work: {},
  major_significance: {
    // Written by the citations job (OpenAlex, Europe PMC, Semantic Scholar).
    openalex_total: "512",
    openalex_citing_works: "447",
    openalex_evidence: ev("citation-analysis", "Citation analysis of my publications (OpenAlex)"),
    citing_institutes: "587",
    citing_countries: "47",
    citing_continents: "North America, South America, Europe, Asia, Africa and Oceania",
    citing_fields: "44",
    citing_funders: "463",
    notable_institutions: "Harvard University, Columbia University, the University of Pennsylvania and Cornell University",
    citing_country_counts: JSON.stringify([
      { code: "US", count: 160 }, { code: "CN", count: 71 }, { code: "GB", count: 28 }, { code: "DE", count: 25 },
      { code: "JP", count: 18 }, { code: "CA", count: 16 }, { code: "AU", count: 12 }, { code: "FR", count: 11 },
      { code: "IT", count: 10 }, { code: "KR", count: 9 }, { code: "IN", count: 9 }, { code: "BR", count: 7 },
      { code: "ES", count: 7 }, { code: "NL", count: 6 }, { code: "SG", count: 4 }, { code: "ZA", count: 3 },
      { code: "SE", count: 3 }, { code: "CH", count: 3 }, { code: "MX", count: 2 }, { code: "EG", count: 1 },
    ]),
    icite_evidence: ev("icite", "iCite report"),
    nobel_year: "2010",
    nobel_field: "cell and molecular biology",
    nobel_citations_evidence: ev("nobel-cites", "Citation counts of the 2010 laureate papers"),
    nobel_rcr_evidence: ev("nobel-rcr", "RCR of the 2010 laureate papers"),
    rationale_correlation_evidence: ev("rationale1", "Citations correlate with impact (reference)"),
    rationale_laureates_evidence: ev("rationale2", "Nobel laureates are highly cited (reference)"),
    rationale_fields_evidence: ev("rationale3", "Field citation rates differ (reference)"),
    rationale_age_evidence: ev("rationale4", "Older papers accrue more citations (reference)"),
  },
  top_of_field: {
    my_papers: "15",
    my_citations: "471",
    my_h_index: "11",
    comparison_window: "2008 to 2023",
    comparison_evidence: ev("comparison", "Profile comparison printouts"),
    beamplot_evidence: ev("beamplot", "Web of Science beamplot"),
  },
  prospective_benefit: {
    benefit_statement:
      "Cell and molecular biology explains how cells work in health and in disease, and its discoveries drive new medical treatments, better crops and new biotechnology.",
    benefit_evidence: ev("benefit-source", "Importance of cell and molecular biology (source)"),
    niw_approval: ev("niw", "NIW approval notice"),
  },
};

/**
 * Scramble upload order deterministically (reverse, then interleave) so the
 * letter's first-citation numbering cannot accidentally match upload order.
 */
function scramble(list: EvidenceItem[]): EvidenceItem[] {
  const reversed = [...list].reverse();
  const out = [...reversed.filter((_, i) => i % 2 === 1), ...reversed.filter((_, i) => i % 2 === 0)];

  return out.map((item, index) => ({ ...item, orderIndex: index }));
}

/** An extra upload the letter never cites (it must not become an exhibit). */
ev("unused-draft", "Unused draft document");

export const FULL_PETITION = {
  rows,
  inputs,
  evidence: scramble(items),
};
