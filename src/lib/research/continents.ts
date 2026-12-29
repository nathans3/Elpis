/**
 * The continent of each country (ISO 3166-1 alpha-2), for "researchers in N
 * countries across M continents" and for spreading the shortlist of citing
 * papers across the world.
 */

export type Continent = "Africa" | "Asia" | "Europe" | "North America" | "South America" | "Oceania";

const GROUPS: Record<Continent, string> = {
  Africa:
    "DZ AO BJ BW BF BI CV CM CF TD KM CG CD CI DJ EG GQ ER SZ ET GA GM GH GN GW KE LS LR LY MG MW ML MR MU YT MA MZ NA NE NG RE RW SH ST SN SC SL SO ZA SS SD TZ TG TN UG EH ZM ZW",
  Asia:
    "AF AM AZ BH BD BT BN KH CN CY GE HK IN ID IR IQ IL JP JO KZ KW KG LA LB MO MY MV MN MM NP KP OM PK PS PH QA SA SG KR LK SY TW TJ TH TL TR TM AE UZ VN YE",
  Europe:
    "AL AD AT BY BE BA BG HR CZ DK EE FO FI FR DE GI GR GG HU IS IE IM IT JE XK LV LI LT LU MT MD MC ME NL MK NO PL PT RO RU SM RS SK SI ES SE CH UA GB VA AX",
  "North America":
    "AI AG AW BS BB BZ BM BQ VG CA KY CR CU CW DM DO SV GL GD GP GT HT HN JM MQ MX MS NI PA PR BL KN LC MF PM VC SX TT TC US VI",
  "South America": "AR BO BR CL CO EC FK GF GY PY PE SR UY VE",
  Oceania: "AS AU CK FJ PF GU KI MH FM NR NC NZ NU NF MP PW PG PN WS SB TK TO TV UM VU WF",
};

const BY_CODE = new Map<string, Continent>();

for (const [continent, codes] of Object.entries(GROUPS) as [Continent, string][]) {
  for (const code of codes.split(/\s+/)) BY_CODE.set(code, continent);
}

export function continentOf(iso2: string): Continent | null {
  return BY_CODE.get(iso2.trim().toUpperCase()) ?? null;
}

/** "Africa, Asia, Europe…" in a stable order, from a set of country codes. */
export function continentsOf(iso2Codes: Iterable<string>): Continent[] {
  const order: Continent[] = ["North America", "South America", "Europe", "Africa", "Asia", "Oceania"];
  const found = new Set<Continent>();

  for (const code of iso2Codes) {
    const continent = continentOf(code);

    if (continent) found.add(continent);
  }

  return order.filter((continent) => found.has(continent));
}
