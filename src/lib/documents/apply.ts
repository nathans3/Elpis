import type { DocReading } from "./read";

/**
 * What a newly uploaded document fills in a table row (only empty cells; the
 * user checks everything): a review email gives the journal, year and
 * manuscript title; a presentation's evidence gives the meeting, title and
 * any award with its exact wording.
 */
export function valuesFromReading(tableKey: string, values: Record<string, string>, reading: DocReading): Record<string, string> {
  const next = { ...values };
  const fill = (field: string, value: string | undefined) => {
    if (value?.trim() && !(next[field] ?? "").trim()) next[field] = value.trim();
  };
  const year = (value: string) => (/^(19|20)\d{2}$/.test(value.trim()) ? value.trim() : "");

  if (tableKey === "manuscript_reviews") {
    const review = reading.fields.review;
    fill("journal", review.journal);
    fill("year", year(review.year));
    fill("manuscript_title", review.manuscript_title);
  }

  if (tableKey === "presentations") {
    const presentation = reading.fields.presentation;
    fill("conference", presentation.conference);
    fill("year", year(presentation.year));
    fill("venue", presentation.venue);
    fill("abstract_title", presentation.abstract_title);
    fill("presentation_type", presentation.presentation_type);
    fill("abstract_published", presentation.abstract_published);

    if (!next.award && presentation.award.trim()) {
      next.award = presentation.award.trim();
      next.award_quote = presentation.award_quote.trim();
      next.award_emphasis = presentation.award_emphasis.filter((word) => presentation.award_quote.toLowerCase().includes(word.toLowerCase())).join(" | ");
    }
  }

  return next;
}
