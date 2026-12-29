import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { STANDARD_REFERENCES } from "@/lib/references/standard";
import { matchQuote, quotePieces } from "@/lib/quotes/match";

/**
 * Every shipped standard quote must be verbatim from its source. The fixtures
 * are text excerpts of the live sources (USCIS Policy Manual, open-access papers, FAQ pages).
 */
const SOURCES: Record<string, string> = {
  "https://www.uscis.gov/policy-manual/volume-6-part-f-chapter-2": "uscis-pm-v6-f-ch2.txt",
  "https://www.uscis.gov/policy-manual/volume-6-part-f-chapter-5": "uscis-pm-v6-f-ch5.txt",
  "https://doi.org/10.1371/journal.pbio.1002541": "hutchins-2016-rcr.txt",
  "https://www.semanticscholar.org/faq": "semantic-scholar-faq.txt",
  "https://pmc.ncbi.nlm.nih.gov/articles/PMC1283832/": "hirsch-2005.txt",
  "https://doi.org/10.1371/journal.pone.0195509": "vavrycuk-2018.txt",
  "https://doi.org/10.1038/embor.2013.9": "bornmann-marx-2013.txt",
  "https://scholar.google.com/intl/en/scholar/metrics.html": "google-scholar-metrics.txt",
};

describe("standard references", () => {
  for (const reference of STANDARD_REFERENCES) {
    const source = readFileSync(
      join(__dirname, "../fixtures/references", SOURCES[reference.url]!),
      "utf8",
    );

    for (const quote of reference.quotes) {
      it(`${reference.id}.${quote.id} is verbatim`, () => {
        expect(matchQuote(quote.text, source)).toMatchObject({ ok: true });

        for (const phrase of quote.emphasis) {
          expect(quote.text).toContain(phrase);
        }
      });
    }
  }
});

describe("quote matching", () => {
  const source =
    "Evidence that the person’s work was funded, patented, or published [27], while potentially demonstrating the work’s originality, will not necessarily establish it.";

  it("accepts omissions, bracketed alterations and footnote markers", () => {
    expect(matchQuote("[e]vidence that the person's work was funded, … while potentially demonstrating", source).ok).toBe(true);
    expect(matchQuote("work was funded, patented, or published, while potentially", source).ok).toBe(true);
  });

  it("reads a passage across a page break of a captured page", () => {
    const printed =
      "such as the person has a high h-index for\nthe field. Depending on the field and the comparative data the petitioner provides, such evidence\n[42]\n[46]\nhttps://www.uscis.gov/policy-manual/volume-6-part-f-chapter-2 — captured 2026-11-30T23:40:50.341Z — page 22/29\nmay indicate a person’s high overall standing";

    expect(matchQuote("a high h-index for the field. Depending on the field and the comparative data the petitioner provides, such evidence may indicate a person’s high overall standing", printed).ok).toBe(true);
  });

  it("rejects paraphrases and out-of-order fragments", () => {
    expect(matchQuote("work was paid for, patented, or published", source)).toMatchObject({ ok: false });
    expect(matchQuote("will not necessarily establish … work was funded", source).ok).toBe(false);
  });

  it("ignores pieces that are only brackets or punctuation", () => {
    expect(quotePieces("[P]ublished … [emphasis added] … more text")).toEqual(["ublished", "more text"]);
  });
});

describe("Elpis's own summaries", () => {
  it("drop quotation marks around short terms, never around real quotations", async () => {
    const { withoutScareQuotes } = await import("@/lib/quotes/match");

    expect(withoutScareQuotes('This article studied the cell\'s "integrated stress response" in the brain.')).toBe("This article studied the cell's integrated stress response in the brain.");
    const long = "They wrote “this pathway is necessary for fertilization in many invertebrate species we studied”.";
    expect(withoutScareQuotes(long)).toBe(long);
  });
});
