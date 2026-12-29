/**
 * Short ⓘ explanations: what the user is looking at, and what it needs.
 * Keys: help.part.<taskId>, help.table.<tableKey>, help.quotes.<subjectType>.<kind>.
 */
export const help: Record<string, string> = {
  // Parts of each section (agent tasks)
  "help.part.continued_work_section":
    "Section I, written for you from your documents. I.A confirms your current job from your employment letter (employer and job title). I.B affirms you will keep working in your field in the U.S., naming the U.S. institutions of your co-authors as read from PubMed. Nothing to type: check your employment letter in Your record.",
  "help.part.employment_letter":
    "Section I.A. One sentence confirming your current job, citing your employment letter or contract as the exhibit. Needs: employer, job title, and the letter PDF (Your record).",
  "help.part.personal_statement":
    "Section I.B. Affirms you will keep working in your field in the U.S. Elpis adds the U.S. institutions you collaborate with, taken from your co-authors' affiliations.",
  "help.part.collaborator_affiliations":
    "Every co-author's institution and country, filled from PubMed when your papers have PMIDs. Used to show your U.S. collaborations in I.B. Fill in any cells Elpis could not confirm.",
  "help.part.judging_section":
    "Criterion: judging the work of others, on one page. Manuscript reviews (each with the journal's completion email), editorial boards (you give the journal; Elpis finds the board page that lists you and files it), and any previous USCIS finding on this criterion, read from your decisions.",
  "help.part.judging_reviews":
    "Criterion: judging the work of others. Each manuscript you peer-reviewed, with the journal's confirmation or thank-you e-mail as proof.",
  "help.part.judging_boards":
    "Editorial-board or reviewer-board roles. Needs the appointment letter and a quote from the journal's About page describing the journal.",
  "help.part.judging_uscis_prior":
    "Only if USCIS decided an earlier EB-1A petition for you: quote what the officer said about your judging work.",
  "help.part.publications_table":
    "Criterion: authorship of scholarly articles. Your peer-reviewed papers. Enter PMIDs and Elpis fills the rest from PubMed.",
  "help.part.presentations_table":
    "Posters and talks at scientific conferences, with the abstract or program page as proof. Supports authorship and shows recognition.",
  "help.part.authorship_uscis_prior":
    "Only if USCIS decided an earlier EB-1A petition for you: quote what the officer said about your publications.",
  "help.part.media_novelty":
    "News articles about your paper that call the finding new or novel. Needs the article PDF and the exact sentence calling it novel.",
  "help.part.journals_original":
    "Shows your work is original because the journals you published in and the conferences you presented at accept only original research. Elpis quotes each one's own policy page.",
  "help.part.original_uscis":
    "Only if USCIS decided an earlier EB-1A petition for you: quote the officer's statements about the originality of your work.",
  "help.part.funding_agencies":
    "Agencies that funded the research in your papers, filled from PubMed grant data. Competitive funding supports originality.",
  "help.part.media_commentary":
    "News and media coverage of your papers (readership, headline, praise). Shows major significance through wide public attention.",
  "help.part.citation_history":
    "Your total citations and who cites you: institutions, countries, continents, fields and funders, counted by Elpis from open citation indexes, with a world map.",
  "help.part.third_party_use":
    "Specific papers by others that built on, used or validated your findings, found and read by Elpis, each with a one-line summary and the citing paper as proof.",
  "help.part.journals_significance":
    "Shows significance because these journals only publish important findings. Elpis quotes each journal's own About page.",
  "help.part.reviewer_selection":
    "The journals you reviewed for invite only qualified experts. Elpis quotes their reviewer-selection criteria and their rejection rate.",
  "help.part.selective_recognition":
    "When a review picked your paper as one of a few studies out of many (e.g. a review discussing 99 of 3,484 papers). Found by Elpis from the papers citing yours.",
  "help.part.rcr":
    "NIH's Relative Citation Ratio: how cited each paper is compared with NIH-funded papers in the same field and year. Fetched from iCite for papers with PMIDs. Above 1.0 means above average.",
  "help.part.semantic_scholar":
    "Citations Semantic Scholar marks as 'highly influential': other authors built substantially on your work. Fetched automatically for papers with PMIDs.",
  "help.part.fcr":
    "How much more your papers are cited than others in their field (Dimensions' Field Citation Ratio), read by Elpis from each paper's Dimensions page.",
  "help.part.expert_letters":
    "Your recommendation letters in the petition: a table of the experts and their strongest sentences about your work, each checked against the signed letter.",
  "help.part.nobel_comparison":
    "Your most-cited paper against ten papers from the same year by Nobel laureates in your field, found and counted by Elpis.",
  "help.part.sustained_publications":
    "Built automatically from your publication years: shows you have published steadily over time.",
  "help.part.sustained_reviews":
    "Repeated invitations to review for the same journals over the years, from your manuscript reviews.",
  "help.part.leading_institutions":
    "Working at a university with very high research activity (Carnegie, U.S.) or a top QS ranking (elsewhere), for every position on your CV.",
  "help.part.selective_journals":
    "Journals you published in that accept a small share of submissions (50% or less), with the journal's own rate page.",
  "help.part.ranking_journals":
    "Your journals' standing in their best Scimago category and in Google Scholar Metrics.",
  "help.part.beamplot":
    "Each paper's citation percentile against papers of the same field and year (OpenAlex).",
  "help.part.top_journal_reviews":
    "The journals you reviewed for, ranked by Google Scholar Metrics and Scimago.",
  "help.part.peer_comparison":
    "Your papers, citations and h-index over the last ten years against ten established researchers at leading universities.",
  "help.part.benefit_narrative":
    "Section VII. Why your continued work in the U.S. benefits the country, and any National Interest Waiver approval.",

  // Tables
  "help.table.employment_history": "Every position on your CV, current and past. Elpis fills it from your CV; fix a row only if it was read wrong.",
  "help.table.publications":
    "Your published peer-reviewed papers. With a PMID, Elpis fills year, journal, title, co-authors and funding from PubMed.",
  "help.table.presentations": "Each conference poster or talk, with the abstract or program page as proof.",
  "help.table.manuscript_reviews": "Each manuscript you reviewed, with the journal's confirmation e-mail as proof.",
  "help.table.editorial_boards": "Type only the journal. Elpis finds the journal's editorial board page that lists you, files it as the exhibit and reads the board's exact name from it; if it cannot, add your appointment email as the PDF.",
  "help.table.collaborations": "Ongoing collaborations you want to name in your personal statement.",
  "help.table.publication_authors":
    "Every co-author of your papers with institution and country, filled from PubMed. Amber cells could not be confirmed: fill them in.",
  "help.table.publication_grants":
    "Funding agencies named in your papers, filled from PubMed. Amber cells could not be confirmed: fill them in.",
  "help.table.journal_rankings":
    "Each journal's rank and percentile in its best subject category, with the Scimago page as proof.",
  "help.table.unique_journals": "Each distinct journal you have published in, built from your publications.",
  "help.table.journal_profiles":
    "One profile per journal, shared by every section: publisher, acceptance rate, impact factor and About-page quotes.",
  "help.table.publisher_profiles": "Publishers of the journals you reviewed for, and how they select reviewers.",
  "help.table.institutions": "Your employer and peers' institutions, with their Carnegie classification or world ranking.",
  "help.table.quotes": "Every quotation used in the letter. Each is checked word for word against its PDF.",
  "help.table.prior_findings": "Statements from an earlier USCIS decision, quoted exactly.",
  "help.table.media_coverage": "Each news article about your work: outlet, headline, praise, and the article PDF.",
  "help.table.media_summaries": "How many outlets covered each paper (e.g. from an Altmetric page).",
  "help.table.citing_works": "Papers by others that cite and build on yours, with a one-line summary of how.",
  "help.table.selective_recognitions": "Times experts singled out your paper from many candidates.",
  "help.table.publication_metrics":
    "Citation metrics per paper. RCR, citations and influential citations are fetched automatically for papers with PMIDs; FCR and percentiles can be entered.",
  "help.table.nobel_papers": "Papers by Nobel laureates from the same year and field, for the citation comparison.",
  "help.table.peers": "Researchers at leading institutions to compare your output with, and their public profiles.",
  "help.table.figures": "Screenshots you upload for figures (e.g. a media map), shown in the letter.",

  // Quote panels
  "help.quotes.journal.originality":
    "Open the journal's website, find its About or Aims & Scope page, and copy the sentence saying it publishes original research. Save that page as a PDF and attach it. Elpis checks the quote word for word against the PDF.",
  "help.quotes.journal.significance":
    "Copy the sentence from the journal's About page saying it publishes significant, important or high-impact work, and attach that page as a PDF.",
  "help.quotes.journal.about":
    "Copy the journal's own one-sentence description from its About page (e.g. 'a peer-reviewed international journal of …'), and attach the page as a PDF.",
  "help.quotes.publisher.reviewer_criteria":
    "Copy the publisher's rule for choosing reviewers (ideally that reviewers must have made significant contributions to the field) and attach that page as a PDF.",
  "help.quotes.other.about":
    "Copy how the service describes itself on its About or help page, and attach that page as a PDF.",
  "help.quotes.subject":
    "Needs one quotation from this journal's own page plus that page as a PDF. Leave it empty to skip this journal; only journals with a verified quote appear in the letter.",
};
