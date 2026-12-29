import { decodeEntities, stripTags } from "@/lib/pipeline/text";

/**
 * Finding a journal's own About / Aims and scope page without Claude:
 * OpenAlex lists each journal's homepage (by ISSN); the homepage links to its
 * about / aims-and-scope pages; sentences are picked from those pages by
 * plain rules and are quoted only after they are found in the printed page.
 */

export type JournalSentenceKind = "about" | "originality" | "significance";

const NOUN = "(?:research|articles?|papers?|work|studies|findings|manuscripts?|contributions?|results|advances?|discoveries|reports?|science)";
/** The sentence says what the journal publishes or accepts. */
const PUBLISHES = /\b(publish(?:es|ing)?|accepts?|considers?|welcomes?|seeks?|selects?|features?|dedicated to)\b/i;
const ORIGINAL = new RegExp(`\\b(?:original|novel|previously unpublished)\\s+(?:[\\w-]+\\s+){0,2}${NOUN}\\b|\\bon the basis of (?:its|their) originality\\b|\\boriginality\\b`, "i");
const SIGNIFICANT = new RegExp(`\\b(?:significant|important|high[- ]impact|outstanding|exceptional|major|landmark|substantial)\\s+(?:[\\w-]+\\s+){0,2}${NOUN}\\b|\\b(?:importance|significance|broad interest|general interest|highest quality)\\b`, "i");
/** Sentences about something else (authors' duties, sponsors, acknowledgements, fees). */
const OFF_TOPIC = /acknowledg|sponsor|author(?:s|ship)? (?:must|should)|should be avoided|charges?|fees?|ISSN|copyright|licen[cs]e|cookie|\bdata availability\b/i;

/** The page's text as sentences (40-400 characters). */
export function sentencesOf(html: string): string[] {
  const text = decodeEntities(
    stripTags(
      html
        .replace(/<(script|style|noscript|svg|nav|footer|header)[\s\S]*?<\/\1>/gi, " ")
        .replace(/<\/(p|li|h[1-6]|div|section|br|td)>/gi, ".\n"),
    ),
  )
    .replace(/[ \t ]+/g, " ")
    .replace(/\n\s*/g, "\n");

  return text
    .split(/(?<=[.!?])\s+(?=[A-Z“"(])|\n+/)
    .map((sentence) => sentence.replace(/\.{2,}$/, ".").trim())
    .filter((sentence) => sentence.length >= 40 && sentence.length <= 400 && /[.!?]$/.test(sentence) && !/cookie|javascript|browser|log ?in|sign ?in|subscribe/i.test(sentence));
}

/** The best sentence of each kind on a page, by plain rules. */
export function pickJournalSentences(sentences: string[], journalName: string): Partial<Record<JournalSentenceKind, string>> {
  const name = journalName.toLowerCase().replace(/^the\s+/, "").replace(/[^a-z0-9 ]+/g, " ").trim();
  const usable = sentences.filter((sentence) => PUBLISHES.test(sentence) && !OFF_TOPIC.test(sentence));
  const namesJournal = (sentence: string) => {
    const plain = sentence.toLowerCase().replace(/[^a-z0-9 ]+/g, " ");

    return plain.includes(name) || /\b(the|this) journal\b/.test(plain) || /^(it|we)\b/.test(plain);
  };
  const score = (sentence: string) => (namesJournal(sentence) ? 2 : 0) - sentence.length / 1000;
  const best = (test: (sentence: string) => boolean) => usable.filter(test).sort((a, b) => score(b) - score(a))[0];
  const picked: Partial<Record<JournalSentenceKind, string>> = {};
  const originality = best((sentence) => ORIGINAL.test(sentence) && namesJournal(sentence));
  const significance = best((sentence) => SIGNIFICANT.test(sentence) && namesJournal(sentence));
  // "Nature is a weekly international journal…" / "The journal publishes…".
  const about = best((sentence) => {
    const plain = sentence.toLowerCase().replace(/[^a-z0-9 ]+/g, " ").replace(/^the /, "");

    return (plain.startsWith(`${name} `) || /^(this )?journal /.test(plain)) && /\b(is|publishes|publishing)\b/.test(plain);
  });

  if (originality) picked.originality = originality;
  if (significance) picked.significance = significance;
  if (about) picked.about = about;

  return picked;
}

/** Links on a homepage that lead to its about / aims and scope pages. */
export function aboutLinks(html: string, base: string): string[] {
  const links: string[] = [];

  for (const match of html.matchAll(/<a\b[^>]*href=["']([^"'#]+)["'][^>]*>([\s\S]*?)<\/a>/gi)) {
    const href = match[1]!;
    const label = stripTags(match[2] ?? "").toLowerCase();

    if (!/about|aims|scope|overview|journal[- ]information|editorial[- ]polic/i.test(`${href} ${label}`)) continue;

    try {
      const url = new URL(href, base);

      if (/^https?:$/.test(url.protocol) && url.hostname === new URL(base).hostname) links.push(url.toString());
    } catch {
      // Not a usable link.
    }
  }

  // Aims and scope first: it states what the journal publishes.
  return [...new Set(links)].sort((a, b) => Number(/aims|scope/i.test(b)) - Number(/aims|scope/i.test(a))).slice(0, 4);
}

async function fetchHtml(url: string): Promise<string> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15_000);

  try {
    const response = await fetch(url, { signal: controller.signal, redirect: "follow", headers: { Accept: "text/html" } });

    return response.ok && (response.headers.get("content-type") ?? "").includes("html") ? await response.text() : "";
  } catch {
    return "";
  } finally {
    clearTimeout(timer);
  }
}

/** The journal's homepage from OpenAlex (by ISSN, else by name). */
export async function journalHomepage(name: string, issns: string[]): Promise<string> {
  const key = process.env.OPENALEX_API_KEY ? `&api_key=${encodeURIComponent(process.env.OPENALEX_API_KEY)}` : "";
  const queries = [
    ...issns.filter((issn) => /^\d{4}-\d{3}[\dX]$/i.test(issn)).map((issn) => `https://api.openalex.org/sources/issn:${issn}?select=homepage_url${key}`),
    `https://api.openalex.org/sources?search=${encodeURIComponent(name)}&per-page=1&select=homepage_url,display_name${key}`,
  ];

  for (const url of queries) {
    try {
      const data = (await (await fetch(url)).json()) as { homepage_url?: string; results?: { homepage_url?: string }[] };
      const homepage = data.homepage_url ?? data.results?.[0]?.homepage_url ?? "";

      if (homepage) return homepage;
    } catch {
      // Try the next way.
    }
  }

  return "";
}

/**
 * The journal's own page that best states what it publishes, with the
 * sentences picked from it. Null when no page of the journal could be read.
 */
export async function findAboutPageOpen(
  name: string,
  issns: string[],
  needs: JournalSentenceKind[],
): Promise<{ url: string; sentences: Partial<Record<JournalSentenceKind, string>> } | null> {
  const homepage = await journalHomepage(name, issns);

  if (!homepage) return null;

  const home = await fetchHtml(homepage);

  if (!home) return null;

  let best: { url: string; sentences: Partial<Record<JournalSentenceKind, string>> } | null = null;

  for (const url of [...aboutLinks(home, homepage), homepage]) {
    const html = url === homepage ? home : await fetchHtml(url);
    const sentences = pickJournalSentences(sentencesOf(html), name);
    const count = needs.filter((kind) => sentences[kind]).length;

    if (count > 0 && (!best || count > needs.filter((kind) => best!.sentences[kind]).length)) best = { url, sentences };
    if (best && needs.every((kind) => best!.sentences[kind])) break;
  }

  return best;
}
