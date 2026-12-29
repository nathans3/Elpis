import { stripDiacritics, squash } from "./text";

/**
 * Deterministic country resolution for PubMed affiliation strings.
 *
 * Accuracy over coverage: a country is only returned with confidence "high"
 * when the address terminus (the last comma-separated segment) names exactly
 * one country (directly, or via a U.S. state / state + ZIP) and no other
 * segment of the same affiliation is itself a different country. Anything
 * else is "low" and the cell is left blank for the user to fill in. No
 * guessing from city names, institution names, or e-mail domains.
 */

export type CountryConfidence = "high" | "low";

export interface CountryResolution {
  country: string | null;
  confidence: CountryConfidence;
  /** Why a low-confidence result was returned (for the UI note). */
  reason?: "no_country" | "conflict" | "ambiguous" | "empty";
}

/** Canonical display names. USA / UK follow the petition's table style. */
const COUNTRY_ALIASES: Record<string, string[]> = {
  USA: [
    "United States of America",
    "United States",
    "U.S.A.",
    "U.S.A",
    "U. S. A.",
    "USA",
  ],
  UK: [
    "United Kingdom of Great Britain and Northern Ireland",
    "United Kingdom",
    "Great Britain",
    "England",
    "Scotland",
    "Wales",
    "Northern Ireland",
    "U.K.",
  ],
  Afghanistan: ["Afghanistan"],
  Albania: ["Albania"],
  Algeria: ["Algeria"],
  Andorra: ["Andorra"],
  Angola: ["Angola"],
  "Antigua and Barbuda": ["Antigua and Barbuda"],
  Argentina: ["Argentina"],
  Armenia: ["Armenia"],
  Australia: ["Australia", "New South Wales"],
  Austria: ["Austria", "Osterreich"],
  Azerbaijan: ["Azerbaijan"],
  Bahamas: ["Bahamas"],
  Bahrain: ["Bahrain"],
  Bangladesh: ["Bangladesh"],
  Barbados: ["Barbados"],
  Belarus: ["Belarus"],
  Belgium: ["Belgium", "Belgique", "Belgie"],
  Belize: ["Belize"],
  Benin: ["Benin"],
  Bhutan: ["Bhutan"],
  Bolivia: ["Bolivia"],
  "Bosnia and Herzegovina": ["Bosnia and Herzegovina", "Bosnia-Herzegovina"],
  Botswana: ["Botswana"],
  Brazil: ["Brazil", "Brasil"],
  Brunei: ["Brunei Darussalam", "Brunei"],
  Bulgaria: ["Bulgaria"],
  "Burkina Faso": ["Burkina Faso"],
  Burundi: ["Burundi"],
  Cambodia: ["Cambodia"],
  Cameroon: ["Cameroon"],
  Canada: ["Canada"],
  "Cape Verde": ["Cape Verde", "Cabo Verde"],
  "Central African Republic": ["Central African Republic"],
  Chad: ["Chad"],
  Chile: ["Chile"],
  China: [
    "People's Republic of China",
    "Peoples Republic of China",
    "P. R. China",
    "P.R. China",
    "PR China",
    "P.R.China",
    "China",
    "PRC",
  ],
  "Hong Kong": ["Hong Kong SAR", "Hong Kong"],
  Macau: ["Macao SAR", "Macau", "Macao"],
  Taiwan: ["Taiwan", "Republic of China", "ROC", "R.O.C."],
  Colombia: ["Colombia"],
  Comoros: ["Comoros"],
  "DR Congo": [
    "Democratic Republic of the Congo",
    "Democratic Republic of Congo",
    "DR Congo",
    "DRC",
  ],
  "Republic of the Congo": ["Republic of the Congo", "Congo"],
  "Costa Rica": ["Costa Rica"],
  "Cote d'Ivoire": ["Cote d'Ivoire", "Cote dIvoire", "Ivory Coast"],
  Croatia: ["Croatia"],
  Cuba: ["Cuba"],
  Cyprus: ["Cyprus"],
  "Czech Republic": ["Czech Republic", "Czechia"],
  Denmark: ["Denmark", "Danmark"],
  Djibouti: ["Djibouti"],
  Dominica: ["Dominica"],
  "Dominican Republic": ["Dominican Republic"],
  Ecuador: ["Ecuador"],
  Egypt: ["Egypt"],
  "El Salvador": ["El Salvador"],
  "Equatorial Guinea": ["Equatorial Guinea"],
  Eritrea: ["Eritrea"],
  Estonia: ["Estonia"],
  Eswatini: ["Eswatini", "Swaziland"],
  Ethiopia: ["Ethiopia"],
  Fiji: ["Fiji"],
  Finland: ["Finland"],
  France: ["France"],
  Gabon: ["Gabon"],
  Gambia: ["The Gambia", "Gambia"],
  Germany: ["Germany", "Deutschland"],
  Ghana: ["Ghana"],
  Greece: ["Greece"],
  Grenada: ["Grenada"],
  Guatemala: ["Guatemala"],
  Guinea: ["Guinea"],
  "Guinea-Bissau": ["Guinea-Bissau"],
  Guyana: ["Guyana"],
  Haiti: ["Haiti"],
  Honduras: ["Honduras"],
  Hungary: ["Hungary"],
  Iceland: ["Iceland"],
  India: ["India"],
  Indonesia: ["Indonesia"],
  Iran: ["Islamic Republic of Iran", "Iran"],
  Iraq: ["Iraq"],
  Ireland: ["Republic of Ireland", "Ireland"],
  Israel: ["Israel"],
  Italy: ["Italy", "Italia"],
  Jamaica: ["Jamaica"],
  Japan: ["Japan"],
  Jordan: ["Jordan"],
  Kazakhstan: ["Kazakhstan"],
  Kenya: ["Kenya"],
  Kosovo: ["Kosovo"],
  Kuwait: ["Kuwait"],
  Kyrgyzstan: ["Kyrgyzstan", "Kyrgyz Republic"],
  Laos: ["Lao People's Democratic Republic", "Lao PDR", "Laos"],
  Latvia: ["Latvia"],
  Lebanon: ["Lebanon"],
  Lesotho: ["Lesotho"],
  Liberia: ["Liberia"],
  Libya: ["Libya"],
  Liechtenstein: ["Liechtenstein"],
  Lithuania: ["Lithuania"],
  Luxembourg: ["Luxembourg"],
  Madagascar: ["Madagascar"],
  Malawi: ["Malawi"],
  Malaysia: ["Malaysia"],
  Maldives: ["Maldives"],
  Mali: ["Mali"],
  Malta: ["Malta"],
  Mauritania: ["Mauritania"],
  Mauritius: ["Mauritius"],
  Mexico: ["Mexico"],
  Moldova: ["Republic of Moldova", "Moldova"],
  Monaco: ["Monaco"],
  Mongolia: ["Mongolia"],
  Montenegro: ["Montenegro"],
  Morocco: ["Morocco"],
  Mozambique: ["Mozambique"],
  Myanmar: ["Myanmar", "Burma"],
  Namibia: ["Namibia"],
  Nepal: ["Nepal"],
  Netherlands: ["The Netherlands", "Netherlands", "Nederland", "Holland"],
  "New Zealand": ["New Zealand"],
  Nicaragua: ["Nicaragua"],
  Niger: ["Niger"],
  Nigeria: ["Nigeria"],
  "North Korea": ["Democratic People's Republic of Korea", "North Korea", "DPRK"],
  "North Macedonia": ["North Macedonia", "Macedonia"],
  Norway: ["Norway", "Norge"],
  Oman: ["Oman"],
  Pakistan: ["Pakistan"],
  Palestine: ["State of Palestine", "Palestine"],
  Panama: ["Panama"],
  "Papua New Guinea": ["Papua New Guinea"],
  Paraguay: ["Paraguay"],
  Peru: ["Peru"],
  Philippines: ["Philippines"],
  Poland: ["Poland", "Polska"],
  Portugal: ["Portugal"],
  "Puerto Rico": ["Puerto Rico"],
  Qatar: ["Qatar"],
  Romania: ["Romania"],
  Russia: ["Russian Federation", "Russia"],
  Rwanda: ["Rwanda"],
  "Saudi Arabia": ["Kingdom of Saudi Arabia", "Saudi Arabia", "KSA"],
  Senegal: ["Senegal"],
  Serbia: ["Serbia"],
  Seychelles: ["Seychelles"],
  "Sierra Leone": ["Sierra Leone"],
  Singapore: ["Singapore"],
  Slovakia: ["Slovak Republic", "Slovakia"],
  Slovenia: ["Slovenia"],
  Somalia: ["Somalia"],
  "South Africa": ["Republic of South Africa", "South Africa"],
  "South Korea": ["Republic of Korea", "South Korea", "Korea"],
  "South Sudan": ["South Sudan"],
  Spain: ["Spain", "Espana"],
  "Sri Lanka": ["Sri Lanka"],
  Sudan: ["Sudan"],
  Suriname: ["Suriname"],
  Sweden: ["Sweden", "Sverige"],
  Switzerland: ["Switzerland", "Schweiz", "Suisse", "Svizzera"],
  Syria: ["Syrian Arab Republic", "Syria"],
  Tajikistan: ["Tajikistan"],
  Tanzania: ["United Republic of Tanzania", "Tanzania"],
  Thailand: ["Thailand"],
  "Timor-Leste": ["Timor-Leste", "East Timor"],
  Togo: ["Togo"],
  "Trinidad and Tobago": ["Trinidad and Tobago"],
  Tunisia: ["Tunisia"],
  Turkey: ["Turkey", "Turkiye"],
  Turkmenistan: ["Turkmenistan"],
  Uganda: ["Uganda"],
  Ukraine: ["Ukraine"],
  "United Arab Emirates": ["United Arab Emirates", "U.A.E.", "UAE"],
  Uruguay: ["Uruguay"],
  Uzbekistan: ["Uzbekistan"],
  Venezuela: ["Venezuela"],
  Vietnam: ["Viet Nam", "Vietnam"],
  Yemen: ["Yemen"],
  Zambia: ["Zambia"],
  Zimbabwe: ["Zimbabwe"],
};

/** U.S. states, DC and territories that resolve to "USA". */
const US_STATES: Record<string, string> = {
  AL: "Alabama",
  AK: "Alaska",
  AZ: "Arizona",
  AR: "Arkansas",
  CA: "California",
  CO: "Colorado",
  CT: "Connecticut",
  DE: "Delaware",
  DC: "District of Columbia",
  FL: "Florida",
  GA: "Georgia",
  HI: "Hawaii",
  ID: "Idaho",
  IL: "Illinois",
  IN: "Indiana",
  IA: "Iowa",
  KS: "Kansas",
  KY: "Kentucky",
  LA: "Louisiana",
  ME: "Maine",
  MD: "Maryland",
  MA: "Massachusetts",
  MI: "Michigan",
  MN: "Minnesota",
  MS: "Mississippi",
  MO: "Missouri",
  MT: "Montana",
  NE: "Nebraska",
  NV: "Nevada",
  NH: "New Hampshire",
  NJ: "New Jersey",
  NM: "New Mexico",
  NY: "New York",
  NC: "North Carolina",
  ND: "North Dakota",
  OH: "Ohio",
  OK: "Oklahoma",
  OR: "Oregon",
  PA: "Pennsylvania",
  RI: "Rhode Island",
  SC: "South Carolina",
  SD: "South Dakota",
  TN: "Tennessee",
  TX: "Texas",
  UT: "Utah",
  VT: "Vermont",
  VA: "Virginia",
  WA: "Washington",
  WV: "West Virginia",
  WI: "Wisconsin",
  WY: "Wyoming",
};

/**
 * Address terminus + an earlier whole-segment region that are not a conflict,
 * mapped to the value to report ("Hong Kong, China" -> "Hong Kong").
 */
const NESTED_REGIONS: Record<string, string> = {
  "China|Hong Kong": "Hong Kong",
  "China|Macau": "Macau",
  "USA|Puerto Rico": "USA",
};

/** Sentinel for "Georgia", which is both a U.S. state and a country. */
const GEORGIA = "__GEORGIA__";

interface Pattern {
  canonical: string;
  regex: RegExp;
  length: number;
}

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function buildPattern(alias: string, canonical: string): Pattern {
  const folded = stripDiacritics(alias);
  // Short all-caps acronyms (USA, UAE, PRC, ROC, KSA, DRC...) must match
  // case-sensitively so ordinary words are never mistaken for countries.
  const acronym = /^[A-Z.\s]{2,6}$/.test(folded);
  const body = escapeRegex(folded).replace(/\\ /g, "\\s+").replace(/ /g, "\\s+");

  return {
    canonical,
    length: folded.length,
    regex: new RegExp(`(?<![A-Za-z])${body}(?![A-Za-z])`, acronym ? "g" : "gi"),
  };
}

const PATTERNS: Pattern[] = (() => {
  const patterns: Pattern[] = [];

  for (const [canonical, aliases] of Object.entries(COUNTRY_ALIASES)) {
    for (const alias of aliases) {
      patterns.push(buildPattern(alias, canonical));
    }
  }

  for (const name of Object.values(US_STATES)) {
    patterns.push(buildPattern(name, name === "Georgia" ? GEORGIA : "USA"));
  }

  patterns.push(buildPattern("Washington, DC", "USA"));
  patterns.push(buildPattern("Washington DC", "USA"));
  patterns.push(buildPattern("Washington, D.C.", "USA"));
  patterns.push(buildPattern("D.C.", "USA"));
  patterns.push(buildPattern("New England", "USA"));

  // Longest first so "New Mexico" masks "Mexico", "Papua New Guinea" masks
  // "Guinea", "Northern Ireland" masks "Ireland", and so on.
  return patterns.sort((a, b) => b.length - a.length);
})();

const CANONICAL_BY_NAME = new Map<string, string>(
  Object.entries(COUNTRY_ALIASES).flatMap(([canonical, aliases]) =>
    [canonical, ...aliases].map((alias) => [
      stripDiacritics(alias).toLowerCase().replace(/\s+/g, " "),
      canonical,
    ]),
  ),
);

/**
 * Map an explicit country name (e.g. PubMed's Grant/Country "United States")
 * to its canonical display name. Returns null when not recognized.
 */
export function canonicalCountryName(value: string): string | null {
  const key = stripDiacritics(squash(value)).toLowerCase().replace(/\.$/, "");

  return CANONICAL_BY_NAME.get(key) ?? null;
}

/** Find every country mentioned in a text span (longest aliases masked first). */
function countriesIn(text: string): string[] {
  let working = stripDiacritics(text);
  const found: string[] = [];

  for (const pattern of PATTERNS) {
    pattern.regex.lastIndex = 0;
    working = working.replace(pattern.regex, (match) => {
      found.push(pattern.canonical);

      return " ".repeat(match.length);
    });
  }

  return found;
}

const ZIP = String.raw`\d{5}(?:-\d{4})?`;
const STATE_ABBR = Object.keys(US_STATES).join("|");
/** "MA", "MA 02115", "02115 MA", "Boston MA 02115" (state abbr + ZIP). */
const US_ABBR_SEGMENT = new RegExp(
  `^(?:(?:${STATE_ABBR})(?:\\s+${ZIP})?|${ZIP}\\s+(?:${STATE_ABBR}))$`,
);
const US_ABBR_ZIP_ANYWHERE = new RegExp(
  `(?<![A-Za-z])(?:${STATE_ABBR})\\s+${ZIP}(?!\\d)`,
);

/** Remove e-mails, "Electronic address:", trailing author notes "(M.O., J.L.)", trailing punctuation. */
export function cleanAffiliation(raw: string): string {
  let text = raw
    .replace(/electronic address\s*:?/gi, " ")
    .replace(/\S+@\S+/g, " ")
    .replace(/[.;,\s]+$/g, "");

  // Trailing parentheticals and footnote marks: "…, USA (M.O., J.L.)", "…, USA.*"
  for (let pass = 0; pass < 3; pass += 1) {
    const next = text.replace(/\s*\([^()]*\)\s*$/g, "").replace(/[*†‡§¶#\d\s.;,]+$/g, (tail) => (/\d{4,}/.test(tail) ? tail : ""));

    if (next === text) break;

    text = next;
  }

  return squash(text.replace(/[.;,\s]+$/g, ""));
}

/**
 * Major cities whose country is unambiguous, used only when no segment of the
 * address names a country or a U.S. state.
 */
const CITY_COUNTRY: Record<string, string> = {
  boston: "USA", "new york": "USA", bethesda: "USA", baltimore: "USA", philadelphia: "USA", chicago: "USA", houston: "USA",
  seattle: "USA", "san francisco": "USA", "los angeles": "USA", "san diego": "USA", "ann arbor": "USA", pittsburgh: "USA",
  nashville: "USA", "st. louis": "USA", "saint louis": "USA", atlanta: "USA", rochester: "USA", stanford: "USA", "la jolla": "USA",
  london: "UK", oxford: "UK", cambridge: "UK", edinburgh: "UK", manchester: "UK", glasgow: "UK",
  paris: "France", lyon: "France", berlin: "Germany", munich: "Germany", heidelberg: "Germany", hamburg: "Germany",
  tokyo: "Japan", osaka: "Japan", kyoto: "Japan", beijing: "China", shanghai: "China", guangzhou: "China", wuhan: "China",
  seoul: "South Korea", toronto: "Canada", montreal: "Canada", vancouver: "Canada", sydney: "Australia", melbourne: "Australia",
  amsterdam: "Netherlands", stockholm: "Sweden", copenhagen: "Denmark", zurich: "Switzerland", geneva: "Switzerland",
  milan: "Italy", rome: "Italy", madrid: "Spain", barcelona: "Spain", singapore: "Singapore", "tel aviv": "Israel",
  "new delhi": "India", mumbai: "India", bangalore: "India", "sao paulo": "Brazil", "hong kong": "China",
};

/** Comma-separated segments with empty/"and" segments removed. */
export function affiliationSegments(cleaned: string): string[] {
  return cleaned
    .split(",")
    .map((segment) =>
      squash(segment)
        .replace(/^and\s+/i, "")
        .replace(/\s+and$/i, "")
        .replace(/[.;:]+$/g, "")
        .trim(),
    )
    .filter((segment) => segment.length > 0 && !/^and$/i.test(segment));
}

function resolveSegment(segment: string): string[] {
  const folded = stripDiacritics(segment);

  // Dotted abbreviations lose their final dot in cleaning ("U.K." -> "U.K").
  const compact = folded.replace(/[.\s]/g, "").toUpperCase();
  const ABBREVIATIONS: Record<string, string> = {
    US: "USA",
    USA: "USA",
    UK: "UK",
    ROC: "Taiwan",
    PRC: "China",
    PRCHINA: "China",
  };

  if (ABBREVIATIONS[compact]) {
    return [ABBREVIATIONS[compact]!];
  }

  const found = countriesIn(folded);

  if (US_ABBR_SEGMENT.test(folded) || US_ABBR_ZIP_ANYWHERE.test(folded)) {
    found.push("USA");
  }

  return [...new Set(found)];
}

/** Resolve the country of one affiliation string. */
export function resolveCountry(rawAffiliation: string): CountryResolution {
  const cleaned = cleanAffiliation(rawAffiliation ?? "");

  if (!cleaned) {
    return { country: null, confidence: "low", reason: "empty" };
  }

  const segments = affiliationSegments(cleaned);
  let terminus = segments[segments.length - 1] ?? "";
  let candidates = resolveSegment(terminus);
  let walkedBack = false;

  // The address may end in something other than the country (a department,
  // a note): look at the earlier segments, nearest the end first.
  for (let index = segments.length - 2; candidates.length === 0 && index >= 1; index -= 1) {
    const found = resolveSegment(segments[index]!);

    if (found.length > 0) {
      candidates = found;
      terminus = segments[index]!;
      walkedBack = true;
    }
  }

  // A U.S. "State ZIP" anywhere in the string.
  if (candidates.length === 0 && US_ABBR_ZIP_ANYWHERE.test(stripDiacritics(cleaned))) {
    candidates = ["USA"];
    walkedBack = true;
  }

  // Last resort: a major city with an unambiguous country.
  if (candidates.length === 0) {
    const folded = stripDiacritics(cleaned).toLowerCase();
    const cities = [...new Set(Object.entries(CITY_COUNTRY).filter(([city]) => new RegExp(`(?:^|[\\s,])${city.replace(".", "\\.")}(?:$|[\\s,])`).test(folded)).map(([, country]) => country))];

    if (cities.length === 1) {
      return { country: cities[0]!, confidence: "low", reason: "no_country" };
    }
  }

  // "..., Atlanta, Georgia" vs "..., Tbilisi, Georgia".
  if (candidates.includes(GEORGIA)) {
    const usSignal =
      /\bUSA\b|United States/i.test(cleaned) || new RegExp(ZIP).test(cleaned);
    const countrySignal = /Tbilisi|Batumi|Kutaisi/i.test(cleaned);

    candidates = candidates.filter((value) => value !== GEORGIA);

    if (usSignal && !countrySignal) {
      candidates.push("USA");
    } else if (countrySignal && !usSignal) {
      candidates.push("Georgia");
    } else {
      return { country: null, confidence: "low", reason: "ambiguous" };
    }

    candidates = [...new Set(candidates)];
  }

  if (candidates.length === 0) {
    return { country: null, confidence: "low", reason: "no_country" };
  }

  if (candidates.length > 1) {
    return { country: null, confidence: "low", reason: "conflict" };
  }

  let country = candidates[0]!;

  // Another segment that is *entirely* a different country means this string
  // lumps several addresses together; do not guess which one applies.
  for (const segment of segments.slice(0, -1)) {
    if (segment === terminus) continue;

    const whole = canonicalCountryName(segment);

    if (!whole || whole === country) {
      continue;
    }

    const compatible = NESTED_REGIONS[`${country}|${whole}`];

    if (compatible) {
      country = compatible;
      continue;
    }

    return { country: null, confidence: "low", reason: "conflict" };
  }

  // A bare "Korea" or "Macedonia" is most likely the modern state, but it is
  // a guess: fill it in and ask the user to confirm.
  if (/^(korea|macedonia)$/i.test(stripDiacritics(terminus).trim())) {
    return { country, confidence: "low", reason: "ambiguous" };
  }

  // Found away from the end: still a country named in the address, but only
  // trusted outright when the segment is the country (or a U.S. state) itself.
  if (walkedBack && !canonicalCountryName(terminus) && !US_ABBR_SEGMENT.test(stripDiacritics(terminus)) && !Object.values(US_STATES).some((name) => name.toLowerCase() === stripDiacritics(terminus).toLowerCase())) {
    return { country, confidence: "low", reason: "no_country" };
  }

  return { country, confidence: "high" };
}
