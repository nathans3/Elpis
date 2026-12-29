/**
 * PubMed's GrantList names funders with NLM codes ("NIGMS NIH HHS",
 * "Wellcome Trust", "CIHR"). The letter needs the agency's full name.
 * Unknown codes are kept as PubMed wrote them.
 */

const NIH_INSTITUTES: Record<string, string> = {
  NCI: "National Cancer Institute",
  NEI: "National Eye Institute",
  NHLBI: "National Heart, Lung, and Blood Institute",
  NHGRI: "National Human Genome Research Institute",
  NIA: "National Institute on Aging",
  NIAAA: "National Institute on Alcohol Abuse and Alcoholism",
  NIAID: "National Institute of Allergy and Infectious Diseases",
  NIAMS: "National Institute of Arthritis and Musculoskeletal and Skin Diseases",
  NIBIB: "National Institute of Biomedical Imaging and Bioengineering",
  NICHD: "Eunice Kennedy Shriver National Institute of Child Health and Human Development",
  NIDA: "National Institute on Drug Abuse",
  NIDCD: "National Institute on Deafness and Other Communication Disorders",
  NIDCR: "National Institute of Dental and Craniofacial Research",
  NIDDK: "National Institute of Diabetes and Digestive and Kidney Diseases",
  NIEHS: "National Institute of Environmental Health Sciences",
  NIGMS: "National Institute of General Medical Sciences",
  NIMH: "National Institute of Mental Health",
  NIMHD: "National Institute on Minority Health and Health Disparities",
  NINDS: "National Institute of Neurological Disorders and Stroke",
  NINR: "National Institute of Nursing Research",
  NLM: "National Library of Medicine",
  NCATS: "National Center for Advancing Translational Sciences",
  NCCIH: "National Center for Complementary and Integrative Health",
  NCRR: "National Center for Research Resources",
  FIC: "Fogarty International Center",
  OD: "NIH Office of the Director",
};

const OTHER_AGENCIES: Record<string, string> = {
  "NSF": "National Science Foundation",
  "DOD": "U.S. Department of Defense",
  "CDC HHS": "Centers for Disease Control and Prevention",
  "FDA HHS": "U.S. Food and Drug Administration",
  "AHRQ HHS": "Agency for Healthcare Research and Quality",
  "VA": "U.S. Department of Veterans Affairs",
  "HHMI": "Howard Hughes Medical Institute",
  "CIHR": "Canadian Institutes of Health Research",
  "MRC": "Medical Research Council (UK)",
  "BBSRC": "Biotechnology and Biological Sciences Research Council (UK)",
  "CRUK": "Cancer Research UK",
  "ERC": "European Research Council",
  "DFG": "German Research Foundation (DFG)",
  "NHMRC": "National Health and Medical Research Council (Australia)",
  "JSPS": "Japan Society for the Promotion of Science",
};

/** "NIGMS NIH HHS" -> "National Institute of General Medical Sciences (NIH)". */
export function agencyFullName(code: string): string {
  const raw = code.replace(/\s+/g, " ").trim();
  const nih = raw.match(/^([A-Z]+) NIH HHS$/);

  if (nih && NIH_INSTITUTES[nih[1]!]) {
    return `${NIH_INSTITUTES[nih[1]!]} (NIH)`;
  }

  if (/^NIH HHS$/.test(raw)) {
    return "National Institutes of Health";
  }

  return OTHER_AGENCIES[raw] ?? raw;
}
