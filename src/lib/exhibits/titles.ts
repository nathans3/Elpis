import type { EvidenceItem, EvidenceRow } from "@/lib/types";
import { publicationIndex, type PublicationRef } from "@/lib/pipeline/views";
import { decodeEntities, stripTags } from "@/lib/pipeline/text";
import { resolveApplicantRecord } from "@/lib/records/profile";
import { STANDARD_REFERENCES, standardReferenceTag } from "@/lib/references/standard";

/**
 * Suggested exhibit titles in the reference letter's style, derived from the
 * record that cites each document:
 *   "Dr. Jane Doe’s Employment Letter"
 *   "Dr. Jane Doe Publication #13 - Nature communications, 2021"
 *   "PeerJ (2), Manuscript Review, 2021"
 *   "About Journal of Experimental Medicine"
 *   "Dartmouth College - Very High Research Activity"
 * Only facts already in the record are used; nothing is inferred. A document
 * no record points to gets no suggestion.
 */
export function suggestExhibitTitles(input: {
  rows: EvidenceRow[];
  inputs: Record<string, Record<string, string>>;
  evidence: EvidenceItem[];
  /** Account profile; supplies the name when Your record has none. */
  userProfile?: { fullName?: string; field?: string } | null;
}): Map<string, string> {
  const { rows, inputs } = input;
  const record = resolveApplicantRecord(inputs, input.userProfile ?? null);
  const name = displayName(record.fullName);
  // Without a name, titles read naturally without one ("Employment Letter").
  const owner = name ? `${possessive(name)} ` : "";
  const named = (text: string) => (name ? `${name} ${text}` : text.charAt(0).toUpperCase() + text.slice(1));
  const suggestions = new Map<string, string>();
  const active = new Set(input.evidence.filter((item) => item.deletedAt === null).map((item) => item.id));
  const byTable = (key: string) =>
    rows.filter((row) => row.tableKey === key).sort((a, b) => a.rowIndex - b.rowIndex || a.id.localeCompare(b.id));
  const pubs = publicationIndex(byTable("publications"));
  const pubOf = (row: EvidenceRow): PublicationRef | undefined => pubs.get(row.values.pub_row_id ?? "");
  const paper = (pub: PublicationRef | undefined) => (pub ? `${pub.journal} (${pub.year})` : "my publication");

  /** First suggestion wins: the order below is the order of precedence. */
  const suggest = (id: string | undefined, title: string) => {
    const key = id?.trim();

    if (key && active.has(key) && !suggestions.has(key) && title.trim()) {
      suggestions.set(key, title.replace(/\s+/g, " ").trim());
    }
  };
  const each = (row: EvidenceRow, title: string) => row.evidenceItemIds.forEach((id) => suggest(id, title));

  // Your record ------------------------------------------------------------------------------
  const records = inputs.records ?? {};
  suggest(records.employment_letter, `${owner}Employment Letter`);
  suggest(records.degree_certificate, `${owner}${record.degree || "Degree"} Certificate`);
  suggest(records.cv, `${owner}CV`);
  for (const row of byTable("recommendation_letters")) {
    const writer = (row.values.writer_name ?? "").trim();
    const place = (row.values.writer_institution ?? "").trim();
    each(row, writer ? `Letter of recommendation from ${writer}${place ? `, ${place}` : ""}` : "Letter of recommendation");
  }

  for (const row of byTable("prior_petitions")) {
    const form = (row.values.form ?? "").replace(/^other$/, "").trim();
    const date = (row.values.decision_date ?? "").trim();
    each(row, `Previous decision by USCIS on ${owner || "my "}${form || "I-140"} petition${date ? ` (${date})` : ""}`);
  }

  suggest(records.prior_decision, `Previous decision by USCIS on ${owner || "my "}EB-1A petition`);

  // Standard references (the library tags each attached PDF) --------------------------------------
  for (const item of input.evidence) {
    const ref = STANDARD_REFERENCES.find((entry) => item.criterionKeys.includes(standardReferenceTag(entry.id)));

    if (ref) {
      suggest(item.id, ref.title);
    }
  }

  // Intake tables ---------------------------------------------------------------------------------------
  for (const pub of pubs.values()) {
    pub.evidenceItemIds.forEach((id) => suggest(id, named(`Publication #${pub.number} - ${pub.journal}, ${pub.year}`)));
  }

  const reviewSeen = new Map<string, number>();

  for (const row of byTable("manuscript_reviews")) {
    const journal = row.values.journal?.trim() ?? "";
    const year = row.values.year?.trim() ?? "";
    const key = `${journal.toLowerCase()}|${year}`;
    const count = (reviewSeen.get(key) ?? 0) + 1;
    reviewSeen.set(key, count);
    const label = `${journal}${count > 1 ? ` (${count})` : ""}, Manuscript Review`;
    // The completion email is the "Thanks" exhibit, the invitation its own.
    suggest(row.values.completion_pdf, `${label}, Thanks, ${year}`);
    suggest(row.values.invitation_pdf, `${label}, Invitation, ${year}`);
    each(row, `${label}, Thanks, ${year}`);
  }

  for (const row of byTable("editorial_boards")) {
    each(row, `${name || "I"} serve${name ? "s" : ""} on the ${row.values.role?.trim() || "Editorial Board"} of the peer-reviewed international journal, ${row.values.journal?.trim() ?? ""}`);
  }

  for (const row of byTable("presentations")) {
    // "[Conference], [City], [Year]" as in the reference.
    each(row, [row.values.conference, row.values.venue, row.values.year].map((part) => part?.trim()).filter(Boolean).join(", "));
    suggest(row.values.presentation_pdf, [row.values.conference, row.values.venue, row.values.year].map((part) => part?.trim()).filter(Boolean).join(", "));
  }

  // Quotation sources --------------------------------------------------------------------------------------
  for (const row of byTable("quotes")) {
    const subject = row.values.subject?.trim() ?? "";
    const kind = row.values.kind;
    suggest(
      row.values.source_evidence,
      kind === "reviewer_criteria"
        ? `Criteria for selection of reviewers - ${subject}`
        : kind === "expert_review"
          ? `Criteria for Manuscript Review - ${subject}`
          : `About ${subject}`,
    );
  }

  // Media ------------------------------------------------------------------------------------------------------
  for (const row of byTable("media_coverage")) {
    const pub = pubOf(row);
    const outlet = row.values.outlet?.trim() ?? "";
    each(row, `${pub ? `${pub.journal} (${pub.year})` : "My publication"} - News Outlet - ${outlet}`);
    suggest(row.values.readership_evidence, `About ${outlet}`);
  }

  for (const row of byTable("media_summaries")) {
    const count = row.values.outlet_count?.trim();
    each(row, `${count} News outlets discussed my paper published in ${paper(pubOf(row))}`);
  }

  // Major significance -------------------------------------------------------------------------------------------
  const ms = inputs.major_significance ?? {};
  const profilePage = (what: string) => (name ? `${name} - ${what}` : `My citations - ${what}`);
  // The citation analysis Elpis files for IV.B2 (OpenAlex, Europe PMC, Semantic Scholar).
  suggest(ms.openalex_evidence, profilePage("Citation analysis (OpenAlex)"));

  for (const row of byTable("citing_works")) {
    // The citing article itself (the letter's table already gives the summary).
    const title = stripTags(decodeEntities(stripTags(decodeEntities(row.values.citing_title ?? "")))).replace(/\s+/g, " ").trim().replace(/\.$/, "");
    const where = [(row.values.citing_journal ?? "").trim(), (row.values.citing_year ?? "").trim()].filter(Boolean).join(", ");

    each(row, title ? `“${title}”${where ? ` (${where})` : ""}, citing ${paper(pubOf(row))}` : row.values.commentary?.trim() ?? "");
  }

  for (const row of byTable("selective_recognitions")) {
    suggest(row.values.search_evidence, `Number of results retrieved for the search word “${row.values.keyword?.trim() ?? ""}” in PubMed`);
    suggest(row.values.highlight_evidence, `${row.values.authors?.trim() ?? ""} (article highlighting my paper)`);
  }

  suggest(ms.icite_evidence, `${owner || "My "}Relative Citation Ratio (RCR)`);


  for (const row of byTable("publication_metrics")) {
    const pub = pubOf(row);
    const acclaim = row.values.fcr_acclaim?.trim();
    suggest(
      row.values.fcr_evidence,
      acclaim
        ? `My publication in ${pub?.journal ?? "a journal"} is ${acclaim.charAt(0).toUpperCase()}${acclaim.slice(1)} (${pub?.year ?? ""})`
        : `Field Citation Ratio of my publication in ${paper(pub)}`,
    );
  }

  suggest(ms.rationale_correlation_evidence, "Number of citations to scientists’ publications are correlated with other assessments of scientists’ impact or influence");
  suggest(ms.rationale_laureates_evidence, "Nobel Laureates tend to be more highly cited than the average scientists");
  suggest(ms.rationale_fields_evidence, "Different fields have different intrinsic citation rates");
  suggest(ms.rationale_age_evidence, "Older publications have more time to accrue citations than newer publications");
  suggest(ms.nobel_citations_evidence, `Total number of citations -- ${owner || "my "}paper vs. Nobel Laureates’ papers`);
  suggest(ms.nobel_rcr_evidence, `RCR of ${owner || "my "}publication vs. Nobel Laureates’ publications`);

  // Sustained acclaim and top of the field --------------------------------------------------------------------

  for (const row of byTable("publisher_profiles")) {
    suggest(row.values.reviewer_certificate, `${name || "I"} review${name ? "s" : ""} manuscripts for ${row.values.publisher?.trim() ?? ""} journals`);
  }

  for (const row of byTable("institutions")) {
    const institution = row.values.institution?.trim() ?? "";
    suggest(row.values.carnegie_evidence, `${institution} - ${row.values.carnegie?.trim() ?? "Carnegie Classification"}`);
    suggest(row.values.ranking_evidence, `${institution} - ${row.values.world_ranking?.trim() ?? "World University Ranking"}`);
  }

  for (const row of byTable("journal_profiles")) {
    const journal = row.values.journal?.trim() ?? "";
    suggest(row.values.acceptance_evidence, `Acceptance rate of ${journal} is ${row.values.acceptance_rate?.trim() ?? ""}%`);
    suggest(row.values.gs_evidence, `Google Scholar ranking of ${journal}${row.values.gs_category?.trim() ? ` (${row.values.gs_category.trim()})` : ""}`);
  }

  for (const row of byTable("journal_rankings")) {
    each(row, `Scimago ranking of ${row.values.journal?.trim() ?? ""}`);
  }

  const top = inputs.top_of_field ?? {};
  suggest(top.beamplot_evidence, named("Beamplot Summary"));
  suggest(top.comparison_evidence, `Comparative analysis of scientific contributions and their significances: ${name || "my profile"} vs. selected researchers`);

  const benefit = inputs.prospective_benefit ?? {};
  suggest(benefit.benefit_evidence, `Importance of research in ${record.field || "my field"}`);
  suggest(benefit.niw_approval, `USCIS has approved ${owner || "my "}NIW petition`);

  // Two different documents must never share a title in the exhibit list.
  const used = new Map<string, number>();

  for (const [id, title] of suggestions) {
    const count = (used.get(title.toLowerCase()) ?? 0) + 1;
    used.set(title.toLowerCase(), count);

    if (count > 1) {
      suggestions.set(id, `${title} (${count})`);
    }
  }

  return suggestions;
}

/** "Dr. Jane Doe, Ph.D." -> "Dr. Jane Doe" (the reference writes "Dr. Jane Doe’s …"). */
function displayName(fullName: string): string {
  const trimmed = fullName.replace(/,?\s*(ph\.?\s?d\.?|m\.?d\.?)\s*$/i, "").trim();

  // resolveApplicantRecord's placeholder is not a real name.
  return /^(petitioner|the petitioner)$/i.test(trimmed) ? "" : trimmed;
}

function possessive(name: string): string {
  return /s$/i.test(name) ? `${name}’` : `${name}’s`;
}


/**
 * True when an exhibit title is still the uploaded file's name (e.g.
 * "Postdoctoral-Scholar-appointment-letter" or "scan_0042"), i.e. the user never
 * gave it a real title. Typed titles contain spaces and are left alone.
 */
export function looksLikeFileName(title: string): boolean {
  const text = title.trim();

  return text.length > 0 && (/\.(pdf|png|jpe?g)$/i.test(text) || (!/\s/.test(text) && /[-_.]/.test(text)));
}

/** "Postdoctoral-Scholar-appointment-letter.pdf" -> "Postdoctoral Scholar appointment letter". */
export function humanizeFileName(title: string): string {
  const text = title.trim().replace(/\.(pdf|png|jpe?g)$/i, "").replace(/[-_]+/g, " ").replace(/\s+/g, " ").trim();

  return text ? text.charAt(0).toUpperCase() + text.slice(1) : title;
}

/**
 * The title an exhibit is listed under: the user's own title when they gave
 * one, otherwise the reference-style title suggested from the record, and
 * failing that a readable version of the file name.
 */
export function withExhibitTitles(
  evidence: EvidenceItem[],
  context: Omit<Parameters<typeof suggestExhibitTitles>[0], "evidence">,
): EvidenceItem[] {
  const suggestions = suggestExhibitTitles({ ...context, evidence });

  return evidence.map((item) =>
    looksLikeFileName(item.title) ? { ...item, title: suggestions.get(item.id) ?? humanizeFileName(item.title) } : item,
  );
}
