/**
 * The writer's own words about the petitioner's work, from a signed
 * recommendation letter, picked by plain rules (no Claude): sentences that
 * talk about the work and what it achieved, not the formalities of a letter.
 * Each pick is quoted only after it is found word for word in the letter.
 */

const PRAISE =
  /\b(significan\w*|major|important|importance|impact\w*|outstanding|exceptional\w*|extraordinar\w*|pioneer\w*|leading|groundbreaking|ground-breaking|breakthrough|seminal|landmark|transform\w*|novel|original|influential|remarkabl\w*|critical|crucial|substantial|unique|first|top|best|advance[sd]?)\b/gi;
const WORK = /\b(work|research|contribution|contributions|finding|findings|discover\w*|stud(?:y|ies)|paper|papers|publications?|results|method\w*|approach|insight\w*|achievement\w*)\b/i;
const FORMALITIES =
  /\b(I am writing|I write to|it is my pleasure|I am pleased|I have known|my name is|I am a professor|I am the|please (?:do not|don't) hesitate|contact me|sincerely|yours (?:truly|faithfully)|to whom it may concern|I (?:strongly |highly |wholeheartedly )?recommend|recommend (?:him|her|them)|letter of (?:recommendation|support)|in support of (?:his|her|their) petition|my (?:own )?(?:lab|laboratory|group) (?:is|has|works))\b/i;

const ABBREVIATIONS = /\b(Dr|Prof|Mr|Mrs|Ms|Mx|St|Jr|Sr|vs|al|Fig|No|e\.g|i\.e)\.(?=\s)/g;
const KEEP = "\u2024"; // one-dot leader: holds an abbreviation's dot while splitting

/** The letter's sentences (60-450 characters, ending in a full stop). */
export function letterSentences(text: string): string[] {
  return text
    .replace(/-\n(?=[a-z])/g, "")
    .replace(/\s+/g, " ")
    .replace(ABBREVIATIONS, `$1${KEEP}`)
    .split(/(?<=[.!?])\s+(?=[A-Z“"])/)
    .map((sentence) => sentence.replaceAll(KEEP, ".").trim())
    .filter((sentence) => sentence.length >= 60 && sentence.length <= 450 && /[.!?”"]$/.test(sentence));
}

/** How strongly a sentence speaks to the significance of the petitioner's work (0 = not usable). */
export function letterSentenceScore(sentence: string, lastName: string): number {
  if (FORMALITIES.test(sentence)) return 0;

  const praise = new Set((sentence.match(PRAISE) ?? []).map((word) => word.toLowerCase())).size;

  if (praise === 0 || !WORK.test(sentence)) return 0;

  const name = lastName.trim().toLowerCase();
  const aboutThem = (name.length > 1 && sentence.toLowerCase().includes(name)) || /\b(?:his|her|their|(?:Dr|Prof)\.?\s+[A-Z])\b/.test(sentence);

  return praise * 2 + (aboutThem ? 3 : 0) + (/\b(field|community|world|international|clinical|patients?)\b/i.test(sentence) ? 1 : 0);
}

/** The two strongest sentences (best first), and the words to emphasise in each. */
export function pickLetterQuotes(text: string, lastName: string): { quote: string; emphasis: string[] }[] {
  return letterSentences(text)
    .map((sentence) => ({ sentence, score: letterSentenceScore(sentence, lastName) }))
    .filter((entry) => entry.score >= 5)
    .sort((a, b) => b.score - a.score)
    .slice(0, 2)
    .map(({ sentence }) => ({
      quote: sentence,
      emphasis: [...new Set((sentence.match(PRAISE) ?? []).filter((word) => !/^(first|top|best|leading|critical|unique)$/i.test(word)))].slice(0, 3),
    }));
}
