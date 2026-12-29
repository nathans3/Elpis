/**
 * Where an uploaded figure screenshot can go in the letter. Labels name the
 * subsection, not its number: numbers are assigned when the letter is built.
 */
export const FIGURE_PLACEMENTS = [
  { value: "media_commentary", label: "Major significance · Media commentary (after the media summary)" },
  { value: "citation_history", label: "Major significance · Citation history (cited with the countries of citing authors)" },
  { value: "section:continued_work", label: "End of section · Continued work in the field" },
  { value: "section:judging", label: "End of section · Judging the work of others" },
  { value: "section:authorship", label: "End of section · Authorship of scholarly articles" },
  { value: "section:original_contributions", label: "End of section · Original contributions" },
  { value: "section:major_significance", label: "End of section · Major significance" },
  { value: "section:sustained_acclaim", label: "End of section · Sustained acclaim" },
  { value: "section:top_of_field", label: "End of section · Top of the field" },
  { value: "section:prospective_benefit", label: "End of section · Prospective U.S. benefit" },
] as const;
