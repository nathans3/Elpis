/** Research jobs shared by the server runner and the browser (no server code). */

export const AGENT_JOBS = [
  "decisions",
  "journals",
  "boards",
  "news",
  "citations",
  "conferences",
  "reviewers",
  "dimensions",
  "nobel",
  "institutions",
  "rates",
  "scholar",
  "peers",
  "references",
  "letters",
] as const;
export type AgentJob = (typeof AGENT_JOBS)[number];

export const AGENTS_KEY = "agents";

/** Jobs that do useful work from open databases alone (no Claude needed). */
export const WORKS_WITHOUT_CLAUDE: ReadonlySet<AgentJob> = new Set<AgentJob>(["citations", "dimensions", "nobel", "peers", "references", "journals", "letters"]);

export const AGENT_JOB_LABEL: Record<AgentJob, string> = {
  decisions: "Reading previous USCIS decisions",
  journals: "Finding each journal's About page",
  boards: "Finding your editorial board pages",
  news: "Finding news coverage of your papers",
  citations: "Studying the papers that cite your work",
  conferences: "Finding each conference's submission rules",
  reviewers: "Finding how your reviewed journals choose reviewers",
  dimensions: "Reading each paper's Dimensions record",
  nobel: "Comparing your paper with Nobel laureates' papers",
  institutions: "Checking your employers' Carnegie and QS standing",
  rates: "Finding your journals' acceptance rates",
  scholar: "Finding your journals' Google Scholar rankings",
  peers: "Comparing your h-index with leading researchers",
  references: "Printing the standard references (USCIS Policy Manual, metric papers)",
  letters: "Quoting your recommendation letters",
};

export interface JobStatus {
  state: "idle" | "running" | "done" | "failed" | "needs_claude";
  /** Items finished (keys), so a later batch skips them. */
  finished: string[];
  done: number;
  total: number;
  message: string;
  /** Plain sentences about what the job did (newest last). */
  log: string[];
  /** Plain sentences about what the user should do (e.g. add an appointment email). */
  needs?: string[];
  startedAt: string;
  finishedAt?: string;
  /** Fingerprint of the user's data the run read (see job-signature.ts). */
  signature?: string;
  leaseUntil?: string;
}

