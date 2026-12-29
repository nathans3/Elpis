/**
 * Institutions an immigration officer recognises at a glance (Ivy League,
 * Oxbridge, top research universities and institutes worldwide). Used to
 * rank citing papers and to name "top-tier institutions such as …" in the
 * letter. Matched against institution names from OpenAlex.
 */

export interface Prestige {
  /** Display name as the letter prints it. */
  name: string;
  /** 3 = Ivy League / world top 10, 2 = world top ~50, 1 = renowned national. */
  tier: 1 | 2 | 3;
  ivy?: boolean;
  pattern: RegExp;
}

const p = (name: string, tier: 1 | 2 | 3, pattern: RegExp, ivy = false): Prestige => ({ name, tier, pattern, ivy });

export const PRESTIGIOUS: Prestige[] = [
  // Ivy League
  p("Harvard University", 3, /\bharvard\b/i, true),
  p("Yale University", 3, /\byale\b/i, true),
  p("Princeton University", 3, /\bprinceton university\b/i, true),
  p("Columbia University", 3, /\bcolumbia university\b/i, true),
  p("University of Pennsylvania", 3, /\buniversity of pennsylvania\b|\bupenn\b|\bperelman school\b/i, true),
  p("Cornell University", 3, /\bcornell\b|\bweill cornell\b/i, true),
  p("Brown University", 3, /\bbrown university\b/i, true),
  p("Dartmouth College", 3, /\bdartmouth\b/i, true),
  // United States
  p("Massachusetts Institute of Technology", 3, /\bmassachusetts institute of technology\b|\bMIT\b/, false),
  p("Stanford University", 3, /\bstanford\b/i),
  p("California Institute of Technology", 3, /\bcalifornia institute of technology\b|\bcaltech\b/i),
  p("University of Chicago", 2, /\buniversity of chicago\b/i),
  p("Johns Hopkins University", 3, /\bjohns hopkins\b/i),
  p("University of California, Berkeley", 2, /\buniversity of california,? berkeley\b|\buc berkeley\b/i),
  p("University of California, San Francisco", 2, /\bsan francisco\b.*university of california|\bucsf\b|university of california,? san francisco/i),
  p("University of California, Los Angeles", 2, /\bucla\b|university of california,? los angeles/i),
  p("University of California, San Diego", 2, /\bucsd\b|university of california,? san diego/i),
  p("Duke University", 2, /\bduke university\b/i),
  p("Northwestern University", 2, /\bnorthwestern university\b/i),
  p("University of Michigan", 2, /\buniversity of michigan\b/i),
  p("Washington University in St. Louis", 2, /\bwashington university\b.*(st\.? louis|saint louis)|\bwashington university school of medicine\b/i),
  p("University of Washington", 2, /^university of washington\b|\buniversity of washington\b(?!.*st\.? louis)/i),
  p("Vanderbilt University", 1, /\bvanderbilt\b/i),
  p("Rockefeller University", 2, /\brockefeller university\b/i),
  p("Memorial Sloan Kettering Cancer Center", 2, /\bsloan[- ]kettering\b/i),
  p("Mayo Clinic", 2, /\bmayo clinic\b/i),
  p("Broad Institute", 2, /\bbroad institute\b/i),
  p("Scripps Research", 2, /\bscripps research\b/i),
  p("National Institutes of Health", 2, /\bnational institutes? of health\b|\bNIH\b/),
  p("New York University", 1, /\bnew york university\b|\bnyu\b/i),
  p("Baylor College of Medicine", 1, /\bbaylor college of medicine\b/i),
  // Europe
  p("University of Oxford", 3, /\buniversity of oxford\b/i),
  p("University of Cambridge", 3, /\buniversity of cambridge\b/i),
  p("Imperial College London", 3, /\bimperial college\b/i),
  p("University College London", 2, /\buniversity college london\b|\bUCL\b/),
  p("King's College London", 2, /\bking'?s college london\b/i),
  p("University of Edinburgh", 2, /\buniversity of edinburgh\b/i),
  p("ETH Zurich", 3, /\beth z(u|ü)rich\b|\bswiss federal institute of technology\b/i),
  p("EPFL", 2, /\bepfl\b|\bécole polytechnique fédérale de lausanne\b|ecole polytechnique federale de lausanne/i),
  p("University of Zurich", 2, /\buniversity of z(u|ü)rich\b/i),
  p("Karolinska Institutet", 3, /\bkarolinska\b/i),
  p("Max Planck Society", 3, /\bmax planck\b/i),
  p("Heidelberg University", 2, /\bheidelberg university\b|\buniversit(ä|a)t heidelberg\b|\bruprecht-karls\b/i),
  p("LMU Munich", 2, /\bludwig[- ]maximilians\b|\bLMU\b/),
  p("Technical University of Munich", 2, /\btechnical university of munich\b|\btechnische universit(ä|a)t m(ü|u)nchen\b/i),
  p("Charité – Universitätsmedizin Berlin", 2, /\bcharit(é|e)\b/i),
  p("Institut Pasteur", 2, /\binstitut pasteur\b|\bpasteur institute\b/i),
  p("Sorbonne University", 2, /\bsorbonne\b/i),
  p("Université PSL", 2, /\bpsl\b|\bécole normale supérieure\b|ecole normale superieure/i),
  p("KU Leuven", 2, /\bku leuven\b/i),
  p("University of Amsterdam", 1, /\buniversity of amsterdam\b/i),
  p("Leiden University", 1, /\bleiden university\b/i),
  p("University of Copenhagen", 2, /\buniversity of copenhagen\b/i),
  p("University of Helsinki", 1, /\buniversity of helsinki\b/i),
  p("University of Oslo", 1, /\buniversity of oslo\b/i),
  p("EMBL", 2, /\bEMBL\b|\beuropean molecular biology laboratory\b/i),
  p("Weizmann Institute of Science", 2, /\bweizmann\b/i),
  // Asia
  p("University of Tokyo", 3, /\buniversity of tokyo\b/i),
  p("Kyoto University", 2, /\bkyoto university\b/i),
  p("Osaka University", 1, /\bosaka university\b/i),
  p("RIKEN", 2, /\briken\b/i),
  p("National University of Singapore", 3, /\bnational university of singapore\b/i),
  p("Nanyang Technological University", 2, /\bnanyang technological\b/i),
  p("Tsinghua University", 2, /\btsinghua\b/i),
  p("Peking University", 2, /\bpeking university\b/i),
  p("University of Hong Kong", 2, /\buniversity of hong kong\b/i),
  p("Seoul National University", 2, /\bseoul national university\b/i),
  p("KAIST", 2, /\bkaist\b|\bkorea advanced institute of science\b/i),
  p("Indian Institute of Science", 1, /\bindian institute of science\b/i),
  // Oceania
  p("University of Melbourne", 2, /\buniversity of melbourne\b/i),
  p("University of Sydney", 2, /\buniversity of sydney\b/i),
  p("Australian National University", 2, /\baustralian national university\b/i),
  p("University of Queensland", 1, /\buniversity of queensland\b/i),
  p("Monash University", 1, /\bmonash\b/i),
  p("University of Auckland", 1, /\buniversity of auckland\b/i),
  // Americas (outside the US)
  p("University of Toronto", 2, /\buniversity of toronto\b/i),
  p("McGill University", 2, /\bmcgill\b/i),
  p("University of British Columbia", 2, /\buniversity of british columbia\b/i),
  p("University of São Paulo", 2, /\buniversity of s(ã|a)o paulo\b|\buniversidade de s(ã|a)o paulo\b/i),
  p("UNICAMP", 1, /\bunicamp\b|\bstate university of campinas\b/i),
  p("National Autonomous University of Mexico", 1, /\bunam\b|\bnational autonomous university of mexico\b/i),
  // Africa
  p("University of Cape Town", 1, /\buniversity of cape town\b/i),
  // Industry research
  p("Genentech", 2, /\bgenentech\b/i),
  p("AstraZeneca", 1, /\bastrazeneca\b/i),
  p("Novartis", 1, /\bnovartis\b/i),
];

/** The best-known institution among a list of affiliation names, if any. */
export function prestigeOf(institutions: string[]): Prestige | null {
  let best: Prestige | null = null;

  for (const name of institutions) {
    for (const entry of PRESTIGIOUS) {
      if (entry.pattern.test(name) && (!best || entry.tier > best.tier)) best = entry;
    }
  }

  return best;
}
