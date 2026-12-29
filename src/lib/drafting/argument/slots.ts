import type { EvidenceRow } from "@/lib/types";
import { publicationIndex, uniqueUsInstitutionRows } from "@/lib/pipeline/views";
import { withoutScareQuotes } from "@/lib/quotes/match";

/**
 * Argument slots: the places in the letter where the reference petition
 * reasons about the evidence ("why this matters") rather than only stating
 * it. An AI agent may draft these, but only from the facts listed here, and
 * the draft is checked (validateArgument) before it can be used. Without an
 * accepted draft, each slot keeps its fixed template wording.
 */

export interface ArgumentFacts {
  /** What the paragraph must establish, in the regulation's terms. */
  standard: string;
  /** Plain facts from the record the paragraph may use. */
  facts: string[];
  /** Every number the paragraph may mention (as written in the record). */
  numbers: string[];
}

export interface ArgumentSlot {
  id: string;
  criterionKey: string;
  /** Agent part the slot belongs to (where its panel is shown). */
  taskId: string;
  label: string;
  facts: ArgumentFacts;
}

/** Saved drafts live in the criterion's inputs under this prefix. */
export const ARGUMENT_PREFIX = "argument.";

export interface SavedArgument {
  text: string;
  /** Hash of the facts it was written from; a change makes it stale. */
  factsHash: string;
  model: string;
  promptVersion: string;
  /** "ai" (accepted as drafted) or "edited" (changed by the user). */
  origin: "ai" | "edited";
  savedAt: string;
}

function fnv1a(text: string): string {
  let hash = 0x811c9dc5;

  for (let index = 0; index < text.length; index += 1) {
    hash ^= text.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193);
  }

  return (hash >>> 0).toString(36);
}

export function factsHash(facts: ArgumentFacts): string {
  return fnv1a(JSON.stringify(facts));
}

const numbersIn = (text: string) => text.match(/\d[\d,]*(?:\.\d+)?/g) ?? [];
const clean = (value: string | undefined) => (value ?? "").replace(/\s+/g, " ").trim();

/** The slots a criterion offers, built from its current record. */
export function argumentSlots(input: {
  criterionKey: string;
  rowsByTable: Record<string, EvidenceRow[]>;
  inputs: Record<string, string>;
  record: { field: string; employer: string; jobTitle: string };
}): ArgumentSlot[] {
  const rows = (key: string) => [...(input.rowsByTable[key] ?? [])].sort((a, b) => a.rowIndex - b.rowIndex);
  const pubs = publicationIndex(rows("publications"));
  const slots: ArgumentSlot[] = [];

  if (input.criterionKey === "major_significance") {
    for (const row of rows("media_coverage").filter((entry) => entry.values.featured === "yes")) {
      const pub = pubs.get(row.values.pub_row_id ?? "");

      if (!pub) {
        continue;
      }

      const facts = [
        `Paper: "${pub.title}" in ${pub.journal} (${pub.year}).`,
        `News outlet: ${clean(row.values.outlet)}; headline: "${clean(row.values.headline)}".`,
        row.values.acclaim_quote ? `The article says: "${clean(row.values.acclaim_quote)}".` : "",
        row.values.excerpt ? `Excerpt: "${clean(row.values.excerpt)}".` : "",
        row.values.readership_quote ? `About the outlet: "${clean(row.values.readership_quote)}".` : "",
      ].filter(Boolean);
      slots.push({
        id: `media.${row.id}`,
        criterionKey: "major_significance",
        taskId: "media_commentary",
        label: `Why the ${clean(row.values.outlet)} coverage shows major significance`,
        facts: {
          standard:
            "8 CFR 204.5(h)(3)(v): original contributions of major significance in the field. Explain what impact the outlet attributes to the findings and why that indicates major significance.",
          facts,
          numbers: facts.flatMap(numbersIn),
        },
      });
    }

    const citing = rows("citing_works").filter((row) => clean(row.values.commentary));

    if (citing.length >= 3) {
      const facts = citing.map((row) => {
        const pub = pubs.get(row.values.pub_row_id ?? "");

        return `${withoutScareQuotes(clean(row.values.commentary))}${pub ? ` (citing my ${pub.journal} ${pub.year} paper)` : ""}.`;
      });
      facts.unshift(`${citing.length} documented uses of my work by other research groups are listed in the table.`);
      slots.push({
        id: "citing_summary",
        criterionKey: "major_significance",
        taskId: "third_party_use",
        label: "Summary of how others used the work",
        facts: {
          standard:
            "USCIS Policy Manual: published research that has provoked widespread commentary on its importance from others working in the field may be probative of major significance. Group the uses (built on, adopted the method, confirmed, applied) and say what the pattern shows.",
          facts,
          numbers: [String(citing.length), ...facts.flatMap(numbersIn)],
        },
      });
    }
  }

  if (input.criterionKey === "top_of_field") {
    const peers = rows("peers");

    if (peers.length >= 3) {
      const facts = peers.map(
        (row) => `${clean(row.values.title)} at ${clean(row.values.institution)}${row.values.country ? `, ${clean(row.values.country)}` : ""}.`,
      );
      const window = clean(input.inputs.comparison_window);

      if (window) {
        facts.push(`Comparison period: ${window}.`);
      }

      facts.push(`My field: ${input.record.field}.`);
      slots.push({
        id: "peer_rationale",
        criterionKey: "top_of_field",
        taskId: "peer_comparison",
        label: "Why these researchers are the right comparison group",
        facts: {
          standard:
            "Final merits: the comparison must be fair. Explain that the peers work in the same field, hold established faculty positions at leading institutions, and are compared over the same period, so the comparison is meaningful.",
          facts,
          numbers: [String(peers.length), ...facts.flatMap(numbersIn)],
        },
      });
    }
  }

  if (input.criterionKey === "prospective_benefit") {
    const years = [...pubs.values()].map((pub) => pub.year).filter(Boolean).sort();
    const facts = [
      `My field: ${input.record.field}.`,
      input.record.employer ? `Current position: ${input.record.jobTitle || "researcher"} at ${input.record.employer}.` : "",
      pubs.size > 0 ? `I have published ${pubs.size} peer-reviewed papers${years.length > 0 ? ` between ${years[0]} and ${years[years.length - 1]}` : ""}.` : "",
      input.inputs.benefit_statement ? `Why the field matters (my statement): ${clean(input.inputs.benefit_statement)}` : "",
      // U.S. collaborations, from the co-author affiliations PubMed (and OpenAlex) state.
      ...uniqueUsInstitutionRows(rows("publication_authors"), pubs)
        .slice(0, 8)
        .map((row) => `Co-authored research with researchers at ${clean(row.values.affiliation)} (United States).`),
    ].filter(Boolean);
    slots.push({
      id: "benefit",
      criterionKey: "prospective_benefit",
      taskId: "benefit_narrative",
      label: "How my continued work will benefit the United States",
      facts: {
        standard:
          "8 CFR 204.5(h)(5): the person's entry will substantially benefit prospectively the United States. Tie the current U.S. role, record and field importance to continued benefit, without promising specific outcomes.",
        facts,
        numbers: facts.flatMap(numbersIn),
      },
    });
  }

  return slots;
}

/** Words a filing should not use about the petitioner's own work. */
const OVERCLAIMS = /\b(unprecedented|revolutionary|groundbreaking|world[- ]class|the best|the leading|best in the world|undeniabl[ey]|indisputabl[ey]|guarantee[sd]?|always|never before|the first ever)\b/i;

export interface ArgumentCheck {
  ok: boolean;
  problems: string[];
}

/**
 * The grounding rules every drafted argument must pass before it can be used:
 * no quotation marks (quotations come only from verified records), no number
 * the record does not contain, no overclaiming, and a sensible length.
 */
export function validateArgument(text: string, facts: ArgumentFacts): ArgumentCheck {
  const problems: string[] = [];
  const body = text.trim();

  if (!body) {
    problems.push("The paragraph is empty.");
  }

  if (/["“”]/.test(body)) {
    problems.push("It contains quotation marks; quotations may only come from your verified quotes.");
  }

  const allowed = new Set(facts.numbers.map((value) => value.replace(/,/g, "")));
  const unknown = numbersIn(body)
    .map((value) => value.replace(/,/g, ""))
    .filter((value) => !/^(19|20)\d{2}$/.test(value) && !allowed.has(value));
  // Years are allowed only when they appear in the facts too.
  const unknownYears = numbersIn(body).filter((value) => /^(19|20)\d{2}$/.test(value) && !allowed.has(value));

  if (unknown.length > 0 || unknownYears.length > 0) {
    problems.push(`It mentions numbers that are not in your record: ${[...new Set([...unknown, ...unknownYears])].join(", ")}.`);
  }

  const overclaim = body.match(OVERCLAIMS);

  if (overclaim) {
    problems.push(`It overstates (“${overclaim[0]}”); a filing should stay measured.`);
  }

  const words = body.split(/\s+/).length;

  if (words > 160) {
    problems.push("It is too long (keep it to one paragraph of at most 160 words).");
  }

  return { ok: problems.length === 0, problems };
}

/** A saved argument for a slot, when it still matches the current record. */
export function acceptedArgument(inputs: Record<string, string>, slot: ArgumentSlot): SavedArgument | null {
  const raw = inputs[`${ARGUMENT_PREFIX}${slot.id}`];

  if (!raw) {
    return null;
  }

  try {
    const saved = JSON.parse(raw) as SavedArgument;

    return saved.factsHash === factsHash(slot.facts) && validateArgument(saved.text, slot.facts).ok ? saved : null;
  } catch {
    return null;
  }
}

/** The record facts the slots use, from the drafting profile (same on server and in previews). */
export function slotRecord(profile: { field: string; employer: string | null; jobTitle: string | null }) {
  return { field: profile.field, employer: profile.employer ?? "", jobTitle: profile.jobTitle ?? "" };
}

/** The accepted paragraph for a slot while drafting a section, or null (template wording). */
export function argumentFor(
  input: {
    criterionKey: string;
    rowsByTable: Record<string, EvidenceRow[]>;
    inputs: Record<string, string>;
    profile: { field: string; employer: string | null; jobTitle: string | null };
  },
  slotId: string,
): string | null {
  if (!input.inputs[`${ARGUMENT_PREFIX}${slotId}`]) {
    return null;
  }

  const slot = argumentSlots({ ...input, record: slotRecord(input.profile) }).find((entry) => entry.id === slotId);

  return slot ? acceptedArgument(input.inputs, slot)?.text ?? null : null;
}
