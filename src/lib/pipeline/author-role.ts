/**
 * Where the petitioner sits in a paper's author list, in the words a petition
 * uses: first, co-first (equal contribution with the first author), second,
 * co-author (any other place, always with the exact position: "co-author,
 * 4th of 9"), co-last, last (senior) or sole. There is no vague "middle
 * author": every label carries the position. PubMed marks equal contribution
 * with EqualContrib="Y" on each author it applies to.
 * Pure; used on the intake cards, in the tables and by the letter.
 */

export type AuthorRole = "sole" | "first" | "co_first" | "second" | "co_author" | "co_last" | "last";

export interface RoleAuthor {
  position: number;
  equalContrib?: boolean;
}

export const AUTHOR_ROLE_LABEL: Record<AuthorRole, string> = {
  sole: "Sole author",
  first: "First author",
  co_first: "Co-first author",
  second: "Second author",
  co_author: "Co-author",
  co_last: "Co-last author",
  last: "Last (senior) author",
};

/** Roles saved before "middle author" was retired read as co-author. */
export function normalizeRole(role: string | null | undefined): AuthorRole | "" {
  if (!role) return "";
  if (role === "middle") return "co_author";

  return role in AUTHOR_ROLE_LABEL ? (role as AuthorRole) : "";
}

/** 1st, 2nd, 3rd, 4th, 11th, 12th, 13th, 21st … */
export function ordinal(value: number): string {
  const mod100 = value % 100;
  const suffix = mod100 >= 11 && mod100 <= 13 ? "th" : value % 10 === 1 ? "st" : value % 10 === 2 ? "nd" : value % 10 === 3 ? "rd" : "th";

  return `${value}${suffix}`;
}

const ORDINAL_WORDS = ["", "first", "second", "third", "fourth", "fifth", "sixth", "seventh", "eighth", "ninth", "tenth", "eleventh", "twelfth", "thirteenth", "fourteenth", "fifteenth", "sixteenth", "seventeenth", "eighteenth", "nineteenth", "twentieth"];

/** "fourth", or "21st" past twenty (as words read in the letter). */
export function ordinalWord(value: number): string {
  return ORDINAL_WORDS[value] ?? ordinal(value);
}

/** Positions in a run of equal-contribution authors starting at `from`, walking by `step`. */
function equalRun(flags: Map<number, boolean>, from: number, step: 1 | -1, total: number): Set<number> {
  const run = new Set<number>();

  for (let position = from; position >= 1 && position <= total && flags.get(position); position += step) {
    run.add(position);
  }

  return run.size >= 2 ? run : new Set();
}

export function authorRole(position: number, authors: RoleAuthor[], total = Math.max(0, ...authors.map((author) => author.position))): AuthorRole | null {
  if (!Number.isInteger(position) || position < 1 || total < 1 || position > total) {
    return null;
  }

  if (total === 1) {
    return "sole";
  }

  const flags = new Map(authors.map((author) => [author.position, Boolean(author.equalContrib)]));
  const coFirst = equalRun(flags, 1, 1, total);
  const coLast = equalRun(flags, total, -1, total);

  if (coFirst.has(position)) return "co_first";
  if (position === 1) return "first";
  if (coLast.has(position) && !coFirst.has(total)) return "co_last";
  if (position === total) return "last";
  if (position === 2) return "second";

  return "co_author";
}

/**
 * The label with the exact place: "First author (1 of 7)", "Co-author: 4th of 9",
 * "Last (senior) author (9 of 9)", "Sole author". Without a position, the bare
 * role ("Co-author").
 */
export function authorRoleLabel(role: AuthorRole | null | string, position?: number, total?: number): string {
  const value = normalizeRole(role);

  if (!value) return "";

  const label = AUTHOR_ROLE_LABEL[value];

  if (value === "sole") return label;

  if (position && total) {
    return value === "co_author" ? `${label}: ${ordinal(position)} of ${total}` : `${label} (${position} of ${total})`;
  }

  if (position && value === "co_author") return `${label}: ${ordinal(position)} author`;

  return label;
}

/**
 * The adjective used in the letter: "first-author", "co-first-author",
 * "senior-author", and for any other place the exact one ("fourth-author").
 */
export function authorRoleAdjective(role: string | undefined, position?: number): string {
  switch (normalizeRole(role)) {
    case "sole":
      return "sole-author";
    case "first":
      return "first-author";
    case "co_first":
      return "co-first-author";
    case "second":
      return "second-author";
    case "last":
      return "senior-author";
    case "co_last":
      return "co-senior-author";
    case "co_author":
      return position && position > 0 ? `${ordinalWord(position)}-author` : "co-author";
    default:
      return "";
  }
}

export const AUTHOR_ROLE_OPTIONS = (Object.keys(AUTHOR_ROLE_LABEL) as AuthorRole[]).map((value) => ({
  value,
  label: AUTHOR_ROLE_LABEL[value],
}));
