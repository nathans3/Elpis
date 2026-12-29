import "server-only";
import { serverEnv } from "@/lib/env";
import type { JournalEntity } from "./journals";

/**
 * Research provider abstraction for the journal-policy agent. A live provider
 * would perform web search + fetch server-side (key never exposed to the
 * browser). The default "offline" provider does not fabricate sources: it
 * returns the journals that need a source so the user can supply and approve
 * the official URL and verbatim quote, which are then integrity-checked.
 */

export interface JournalResearchPlanItem {
  journal: JournalEntity;
  /** A suggested candidate source, when a live provider is configured. */
  candidateUrl: string | null;
}

export interface ResearchProvider {
  name: string;
  buildPlan(journals: JournalEntity[]): Promise<JournalResearchPlanItem[]>;
}

class OfflineResearchProvider implements ResearchProvider {
  name = "offline";

  async buildPlan(
    journals: JournalEntity[],
  ): Promise<JournalResearchPlanItem[]> {
    return journals.map((journal) => ({ journal, candidateUrl: null }));
  }
}

let cached: ResearchProvider | null = null;

export function getResearchProvider(): ResearchProvider {
  if (cached) {
    return cached;
  }

  // Only the offline provider ships by default; a live adapter would be wired
  // here reading serverEnv.researchProvider and its key from server env only.
  void serverEnv.researchProvider;
  cached = new OfflineResearchProvider();

  return cached;
}
