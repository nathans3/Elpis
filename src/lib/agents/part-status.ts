import type { EvidenceRow } from "@/lib/types";
import type { AgentTaskDefinition } from "./catalog";

export function partOwns(part: AgentTaskDefinition, requirementId: string): boolean {
  const [kind, key] = requirementId.split(":");

  return kind === "input"
    ? (part.inputIds ?? []).includes(key ?? "")
    : part.sources.some((source) => source.tableKey === key);
}

export const PART_TONE = {
  done: "bg-emerald-50 text-emerald-800",
  todo: "bg-amber-50 text-amber-800",
  empty: "bg-slate-100 text-ink-faint",
} as const;

/** Parts whose content is quotations (QuotePanel) rather than table rows. */
const PART_QUOTES: Record<string, { subjectType: string | string[]; kind: string; subjectKey?: string }> = {
  // Journals and conferences that accept only original work.
  journals_original: { subjectType: ["journal", "conference"], kind: "originality" },
  journals_significance: { subjectType: "journal", kind: "significance" },
  // The reviewed journals' own criteria (or, from older records, their publisher's).
  reviewer_selection: { subjectType: ["journal", "publisher"], kind: "reviewer_criteria" },
};

const positive = (value: string | undefined) => Number(value) > 0;

/** Results-only parts: whether Elpis has produced something for them. */
const PART_RESULTS: Record<string, (rows: EvidenceRow[], inputs: Record<string, string>) => boolean> = {
  citation_history: (_rows, inputs) => positive(inputs.openalex_total),
  nobel_comparison: (rows) => rows.some((row) => row.tableKey === "nobel_papers" && row.values.source === "elpis"),
  fcr: (rows) => rows.some((row) => row.tableKey === "publication_metrics" && positive(row.values.fcr)),
  rcr: (rows) => rows.some((row) => row.tableKey === "publication_metrics" && positive(row.values.rcr)),
  semantic_scholar: (rows) => rows.some((row) => row.tableKey === "publication_metrics" && positive(row.values.influential)),
  third_party_use: (rows) => rows.some((row) => row.tableKey === "citing_works"),
  selective_recognition: (rows) => rows.some((row) => row.tableKey === "selective_recognitions"),
  media_commentary: (rows) => rows.some((row) => row.tableKey === "media_coverage"),
  // VI: results found by Elpis, with their pages filed.
  leading_institutions: (rows) =>
    rows.some((row) => row.tableKey === "institutions" && ((row.values.carnegie && row.values.carnegie_evidence) || (row.values.world_ranking && row.values.ranking_evidence))),
  selective_journals: (rows) => rows.some((row) => row.tableKey === "journal_profiles" && Number(row.values.acceptance_rate) > 0 && Boolean(row.values.acceptance_evidence)),
  ranking_journals: (rows) => rows.some((row) => row.tableKey === "journal_rankings" && (row.evidenceItemIds.length > 0 || Boolean(row.values.gs_evidence))),
  top_journal_reviews: (rows) => rows.some((row) => row.tableKey === "journal_rankings" && (row.evidenceItemIds.length > 0 || Boolean(row.values.gs_evidence))),
  beamplot: (rows) => rows.some((row) => row.tableKey === "publication_metrics" && positive(row.values.beamplot_percentile)),
  peer_comparison: (rows) => rows.some((row) => row.tableKey === "peers"),
  sustained_reviews: (rows) => rows.filter((row) => row.tableKey === "manuscript_reviews").length >= 2,
};

/**
 * What a part's badge says. "Done" only when the part has something of its
 * own (required items met, or optional entries or verified quotations added);
 * an optional part with nothing entered says so instead of claiming "Done".
 */
export function partStatus(
  part: AgentTaskDefinition,
  requirements: { id: string; satisfied: boolean; optionalEmpty?: boolean }[],
  rows: EvidenceRow[],
  /** The section's own inputs: parts like citation history are filled there. */
  inputs: Record<string, string> = {},
): { tone: keyof typeof PART_TONE; label: string } {
  const own = requirements.filter((requirement) => partOwns(part, requirement.id));
  const missing = own.filter((requirement) => !requirement.satisfied && !requirement.optionalEmpty).length;

  if (missing > 0) {
    return { tone: "todo", label: `${missing} to fill in` };
  }

  const quotes = PART_QUOTES[part.id];

  if (quotes) {
    const count = rows.filter(
      (row) =>
        row.tableKey === "quotes" &&
        [quotes.subjectType].flat().includes(row.values.subject_type ?? "") &&
        row.values.kind === quotes.kind &&
        (!quotes.subjectKey || row.values.subject_key === quotes.subjectKey) &&
        row.values.verification === "verified",
    ).length;

    return count > 0
      ? { tone: "done", label: `✓ ${count} quotation${count === 1 ? "" : "s"}` }
      : { tone: "empty", label: "No quotation yet" };
  }

  // Parts Elpis fills itself (results only): done once there are results.
  const results = PART_RESULTS[part.id];

  if (results) {
    return results(rows, inputs) ? { tone: "done", label: "✓ Found by Elpis" } : { tone: "empty", label: "Not run yet" };
  }

  const filledInput = (part.inputIds ?? []).some((id) => (inputs[id] ?? "").trim() !== "");

  return own.some((requirement) => requirement.satisfied && !requirement.optionalEmpty) || filledInput
    ? { tone: "done", label: "✓ Done" }
    : { tone: "empty", label: "Optional · not started" };
}
