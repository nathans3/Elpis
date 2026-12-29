import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { canonicalCountryName, resolveCountry } from "@/lib/pipeline/country";
import { extractInstitution, institutionKey } from "@/lib/pipeline/affiliation";
import { parsePubmedXml } from "@/lib/pipeline/pubmed";
import { oxfordList, titleSimilarity } from "@/lib/pipeline/text";

describe("country resolver", () => {
  const cases: [string, string | null][] = [
    ["Department of Medicine, University of California San Diego, La Jolla, CA, USA.", "USA"],
    ["Harvard Medical School, Boston, MA 02115.", "USA"],
    ["Behavioral Neuroscience Research Branch, NIDA NIH, Baltimore, Maryland, and david@nih.gov.", "USA"],
    ["School of Psychology, University of Sydney, 2052 Sydney, New South Wales Australia.", "Australia"],
    ["Karolinska Institutet, Stockholm, Sweden. someone@ki.se", "Sweden"],
    ["Department of Chemistry, University of Oxford, Oxford, UK", "UK"],
    ["Institute of Neurology, UCL, London, England, United Kingdom", "UK"],
    ["Seoul National University, Seoul, Republic of Korea", "South Korea"],
    ["Peking University, Beijing, People's Republic of China", "China"],
    ["China Medical University, Taichung, Taiwan", "Taiwan"],
    ["University of Hong Kong, Hong Kong SAR, China", "Hong Kong"],
    ["Universidad Nacional Autonoma de Mexico, Mexico City, Mexico", "Mexico"],
    ["Los Alamos National Laboratory, Los Alamos, New Mexico", "USA"],
    ["Emory University, Atlanta, Georgia 30322, USA", "USA"],
    ["Ilia State University, Tbilisi, Georgia", "Georgia"],
  ];

  it.each(cases)("%s -> %s", (affiliation, expected) => {
    const result = resolveCountry(affiliation);
    expect(result.country).toBe(expected);
    expect(result.confidence).toBe("high");
  });

  it("only guesses (low confidence) from a major city when no country is stated", () => {
    expect(resolveCountry("Department of Biology, Some Institute, Toronto, Ontario")).toEqual({
      country: "Canada",
      confidence: "low",
      reason: "no_country",
    });
    expect(resolveCountry("Department of Biology, Some Institute, Smallville")).toEqual({
      country: null,
      confidence: "low",
      reason: "no_country",
    });
  });

  it("reads past trailing author notes and finds the country in any segment", () => {
    expect(resolveCountry("Department of Medicine, Harvard Medical School, Boston, MA 02115, USA (M.O., J.L.)").country).toBe("USA");
    expect(resolveCountry("Dept. of Surgery, Leiden University Medical Center, Leiden, The Netherlands. Electronic address: a@b.nl").country).toBe("Netherlands");
    // A U.S. state and ZIP is as good as the country, wherever it sits.
    expect(resolveCountry("Broad Institute, 415 Main Street, Cambridge, MA 02142, Department of Biology")).toEqual({ country: "USA", confidence: "high" });
  });

  it("refuses to guess when one string lumps addresses in different countries", () => {
    const result = resolveCountry(
      "Karolinska Institutet, Stockholm, Sweden, Harvard Medical School, Boston, MA, USA",
    );
    expect(result.country).toBeNull();
    expect(result.reason).toBe("conflict");
  });

  it("treats a bare 'Georgia' as ambiguous", () => {
    expect(resolveCountry("Some University, Georgia").reason).toBe("ambiguous");
  });

  it("does not confuse Indiana with India or a name with a country", () => {
    expect(resolveCountry("Purdue University, West Lafayette, Indiana").country).toBe("USA");
    expect(resolveCountry("").reason).toBe("empty");
  });

  it("maps PubMed grant countries to display names", () => {
    expect(canonicalCountryName("United States")).toBe("USA");
    expect(canonicalCountryName("United Kingdom")).toBe("UK");
    expect(canonicalCountryName("Narnia")).toBeNull();
  });
});

describe("institution extraction", () => {
  const cases: [string, string][] = [
    [
      "Department of Medicine, School of Medicine, University of California San Diego, La Jolla, CA, USA",
      "University of California San Diego",
    ],
    ["Division of Immunology, University of California, San Diego, La Jolla, CA", "University of California, San Diego"],
    ["Department of Neuroscience, Karolinska Institutet, Stockholm, Sweden", "Karolinska Institutet"],
    ["Department of Pathology, Brigham and Women's Hospital, Boston, MA", "Brigham and Women's Hospital"],
    ["Behavioral Neuroscience Research Branch, Intramural Research Program, NIDA NIH, Baltimore, Maryland", "NIDA NIH"],
    [
      "Escola de Ciências da Saúde, Pontifícia Universidade Católica do Rio Grande do Sul-PUCRS, Porto Alegre, RS, Brazil.",
      "Pontifícia Universidade Católica do Rio Grande do Sul-PUCRS",
    ],
    ["Harvard Medical School, Boston, MA", "Harvard Medical School"],
  ];

  it.each(cases)("%s", (affiliation, expected) => {
    expect(extractInstitution(affiliation)).toBe(expected);
  });

  it("returns blank when no segment names an institution", () => {
    expect(extractInstitution("Department of Medicine, Boston, MA")).toBe("");
  });

  it("normalizes institution keys for de-duplication", () => {
    expect(institutionKey("The University of Sydney")).toBe(institutionKey("University of Sydney"));
  });
});

describe("PubMed parsing", () => {
  const fixture = readFileSync(join(__dirname, "../fixtures/pubmed-32051327.xml"), "utf8");

  it("reads authors, affiliations, ISSNs and grants from a real record", () => {
    const [article] = parsePubmedXml(fixture);

    expect(article!.pmid).toBe("32051327");
    expect(article!.years).toContain("2020");
    expect(article!.issns).toEqual(expect.arrayContaining(["15292401", "02706474"]));
    expect(article!.authors[0]).toMatchObject({
      position: 1,
      lastName: "Reiner",
      displayName: "David J Reiner",
    });
    expect(article!.authors[0]!.affiliations).toHaveLength(2);
    expect(article!.grants).toEqual([
      {
        grantId: "FI2 GM128603",
        acronym: "GM",
        agency: "NIGMS NIH HHS",
        country: "United States",
      },
    ]);
  });

  it("ignores PMIDs of cited/commented articles and handles markup and entities", () => {
    const xml = `<?xml version="1.0"?><PubmedArticleSet><PubmedArticle><MedlineCitation>
      <PMID Version="1">11111111</PMID>
      <Article><Journal><ISSN IssnType="Print">0000-0019</ISSN><JournalIssue><PubDate><MedlineDate>2019 Dec-2020 Jan</MedlineDate></PubDate></JournalIssue><Title>Test Journal</Title></Journal>
      <ArticleTitle>Role of <i>Foxp3</i> in T&#x2013;cells &amp; more.</ArticleTitle>
      <AuthorList>
        <Author ValidYN="Y"><LastName>M&#xfc;ller</LastName><ForeName>Anna</ForeName><Initials>A</Initials></Author>
        <Author ValidYN="Y"><CollectiveName>The Consortium</CollectiveName></Author>
        <Author ValidYN="N"><LastName>Wrong</LastName><ForeName>Entry</ForeName></Author>
      </AuthorList></Article>
      <CommentsCorrectionsList><CommentsCorrections><PMID Version="1">99999999</PMID></CommentsCorrections></CommentsCorrectionsList>
      </MedlineCitation></PubmedArticle></PubmedArticleSet>`;
    const [article] = parsePubmedXml(xml);

    expect(article!.pmid).toBe("11111111");
    expect(article!.title).toBe("Role of Foxp3 in T–cells & more.");
    expect(article!.years).toEqual(["2019", "2020"]);
    expect(article!.authors).toHaveLength(1);
    expect(article!.authors[0]!.displayName).toBe("Anna Müller");
    expect(article!.authors[0]!.affiliations).toEqual([]);
    expect(article!.collectiveAuthorCount).toBe(1);
    expect(article!.grants).toEqual([]);
  });
});

describe("text helpers", () => {
  it("scores identical titles as 1 and fragments low", () => {
    expect(
      titleSimilarity(
        "Role of projections between piriform cortex and orbitofrontal cortex",
        "Role of Projections between Piriform Cortex and Orbitofrontal Cortex.",
      ),
    ).toBe(1);
    expect(titleSimilarity("Piriform cortex", "Role of projections between piriform cortex and orbitofrontal cortex")).toBeLessThan(0.5);
    expect(titleSimilarity("Targeting α4β7 integrin", "Targeting alpha4beta7 integrin")).toBe(1);
  });

  it("builds Oxford-comma lists", () => {
    expect(oxfordList(["A"])).toBe("A");
    expect(oxfordList(["A", "B"])).toBe("A and B");
    expect(oxfordList(["A", "B", "C"])).toBe("A, B, and C");
  });
});
