"use client";

import type {
  EvidenceItem,
  EvidenceRow,
  SectionDraft,
} from "@/lib/types";
import type { PipelineStatus } from "@/lib/pipeline/status";

/** Typed browser client for the JSON API. Throws ApiError on failure. */

export class ApiError extends Error {
  code: string;

  constructor(code: string, message?: string) {
    super(message ?? code);
    this.code = code;
  }
}

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    ...init,
    headers: {
      "Content-Type": "application/json",
      ...(init?.headers ?? {}),
    },
  });

  const payload = await res.json().catch(() => null);

  if (!res.ok || !payload?.ok) {
    const code = payload?.error?.code ?? `http_${res.status}`;
    throw new ApiError(code, payload?.error?.message);
  }

  return payload.data as T;
}

export interface PetitionSummary {
  id: string;
  title: string;
  locale: "en";
  status: string;
}

export const api = {
  createPetition: (title: string, locale: "en") =>
    request<PetitionSummary>("/api/petitions", {
      method: "POST",
      body: JSON.stringify({ title, locale }),
    }),

  saveProfile: (values: { fullName?: string; field?: string; locale?: string }) =>
    request<{ updated: boolean }>("/api/profile", {
      method: "POST",
      body: JSON.stringify(values),
    }),

  listEvidence: (petitionId: string) =>
    request<EvidenceItem[]>(`/api/petitions/${petitionId}/evidence`),

  uploadEvidence: async (
    petitionId: string,
    file: File,
    title: string,
    criterionKeys: string[],
    expectedKind?: import("@/lib/documents/kinds").DocKind | null,
  ) => {
    const form = new FormData();
    form.append("file", file);
    form.append("title", title);
    form.append("criterionKeys", criterionKeys.join(","));

    if (expectedKind) {
      form.append("expectedKind", expectedKind);
    }

    const res = await fetch(`/api/petitions/${petitionId}/evidence`, {
      method: "POST",
      body: form,
    });
    const payload = await res.json().catch(() => null);

    if (!res.ok || !payload?.ok) {
      throw new ApiError(payload?.error?.code ?? `http_${res.status}`);
    }

    return payload.data as EvidenceItem & { reading: import("@/lib/documents/read").DocReading | null };
  },

  listLogos: (petitionId: string) =>
    request<import("@/lib/figures/logos").LogoSlot[]>(`/api/petitions/${petitionId}/logos`),

  fillLogos: (petitionId: string) =>
    request<{ key: string; name: string; status: "filled" | "kept" | "not_found" | "unavailable"; source?: string }[]>(
      `/api/petitions/${petitionId}/logos`,
      { method: "POST" },
    ),

  lookupPubmedBatch: (pmids: string[], name?: string, hints?: string[]) =>
    request<import("@/app/api/pubmed/route").PubmedLookup[]>("/api/pubmed", {
      method: "POST",
      body: JSON.stringify({ pmids, name, hints }),
    }),

  /** Attach open-access PDFs (from PubMed Central) to saved publications. */
  attachFullText: (petitionId: string, rowIds?: string[], retry = false) =>
    request<EvidenceRow[]>(`/api/petitions/${petitionId}/fulltext`, {
      method: "POST",
      body: JSON.stringify({ rowIds, retry }),
    }),

  /** Record that the user read a table and confirmed it is right. */
  confirmTable: async (petitionId: string, tableKey: string, rows: EvidenceRow[]) => {
    const { REVIEW_KEY, confirmationValue } = await import("@/lib/records/review");
    const inputs = await request<Record<string, Record<string, string>>>(`/api/petitions/${petitionId}/inputs`);
    const values = { ...(inputs[REVIEW_KEY] ?? {}), [tableKey]: confirmationValue(rows) };
    await request(`/api/petitions/${petitionId}/inputs`, {
      method: "POST",
      body: JSON.stringify({ criterionKey: REVIEW_KEY, values }),
    });

    return values;
  },

  lookupPubmed: async (pmid: string) => {
    const res = await fetch(`/api/pubmed/${encodeURIComponent(pmid)}`, { cache: "no-store" });
    const payload = await res.json().catch(() => null);

    if (!res.ok || !payload?.ok) {
      throw new ApiError(payload?.error?.code ?? `http_${res.status}`);
    }

    return payload.data as { pmid: string; title: string; journal: string; year: string; years: string[] };
  },

  uploadFigure: async (petitionId: string, file: File) => {
    const form = new FormData();
    form.append("file", file);

    const res = await fetch(`/api/petitions/${petitionId}/figures`, { method: "POST", body: form });
    const payload = await res.json().catch(() => null);

    if (!res.ok || !payload?.ok) {
      throw new ApiError(payload?.error?.code ?? `http_${res.status}`);
    }

    return payload.data as { storagePath: string; mime: string; width: number; height: number };
  },

  figureUrl: (petitionId: string, storagePath: string) =>
    `/api/petitions/${petitionId}/figures?path=${encodeURIComponent(storagePath)}`,

  renameEvidence: (petitionId: string, evidenceId: string, title: string) =>
    request<{ id: string }>(
      `/api/petitions/${petitionId}/evidence/${evidenceId}`,
      { method: "PATCH", body: JSON.stringify({ title }) },
    ),

  linkEvidence: (
    petitionId: string,
    evidenceId: string,
    criterionKeys: string[],
  ) =>
    request<{ id: string }>(
      `/api/petitions/${petitionId}/evidence/${evidenceId}`,
      { method: "PATCH", body: JSON.stringify({ criterionKeys }) },
    ),

  deleteEvidence: (petitionId: string, evidenceId: string) =>
    request<{ id: string }>(
      `/api/petitions/${petitionId}/evidence/${evidenceId}`,
      { method: "DELETE" },
    ),

  reorderEvidence: (petitionId: string, evidenceItemId: string, toIndex: number) =>
    request<EvidenceItem[]>(`/api/petitions/${petitionId}/evidence/reorder`, {
      method: "POST",
      body: JSON.stringify({ evidenceItemId, toIndex }),
    }),

  pagesToSave: (petitionId: string) => request<import("@/lib/research/page-request-types").PageRequest[]>(`/api/petitions/${petitionId}/pages`),
  savePage: (petitionId: string, id: string, evidenceItemId: string) =>
    request<{ status: "done" | "not_found"; note: string; filed: string[] }>(`/api/petitions/${petitionId}/pages`, {
      method: "POST",
      body: JSON.stringify({ id, evidenceItemId }),
    }),
  dismissPage: (petitionId: string, id: string) =>
    request<{ id: string }>(`/api/petitions/${petitionId}/pages`, { method: "DELETE", body: JSON.stringify({ id }) }),
  aiStatus: () =>
    request<{ claudeReading: boolean; openalexKey: boolean; pageCapture: { ok: true; browser: string } | { ok: false; reason: string; fix: string } }>("/api/ai/status"),

  agentJobs: (petitionId: string) =>
    request<{ claude: boolean; jobs: Record<import("@/lib/research/job-types").AgentJob, import("@/lib/research/job-types").JobStatus | null> }>(
      `/api/petitions/${petitionId}/agents`,
    ),

  runAgentJob: (petitionId: string, job: import("@/lib/research/job-types").AgentJob, fresh = false) =>
    request<import("@/lib/research/job-types").JobStatus>(`/api/petitions/${petitionId}/agents/${job}`, {
      method: "POST",
      body: JSON.stringify({ fresh }),
    }),

  evidenceUrl: (petitionId: string, evidenceId: string) =>
    request<{ url: string; expiresIn: number }>(
      `/api/petitions/${petitionId}/evidence/${evidenceId}/url`,
    ),

  listRows: (petitionId: string, criterionKey?: string) =>
    request<EvidenceRow[]>(
      criterionKey
        ? `/api/petitions/${petitionId}/rows?criterionKey=${encodeURIComponent(criterionKey)}`
        : `/api/petitions/${petitionId}/rows`,
    ),

  upsertRow: (
    petitionId: string,
    input: {
      rowId?: string;
      criterionKey: string;
      tableKey: string;
      values: Record<string, string>;
      evidenceItemIds: string[];
    },
  ) =>
    request<EvidenceRow>(`/api/petitions/${petitionId}/rows`, {
      method: "POST",
      body: JSON.stringify(input),
    }),

  deleteRow: (petitionId: string, rowId: string) =>
    request<{ id: string }>(`/api/petitions/${petitionId}/rows/${rowId}`, {
      method: "DELETE",
    }),

  getInputs: (petitionId: string) =>
    request<Record<string, Record<string, string>>>(
      `/api/petitions/${petitionId}/inputs`,
    ),

  saveInputs: (
    petitionId: string,
    criterionKey: string,
    values: Record<string, string>,
  ) =>
    request<{ criterionKey: string }>(`/api/petitions/${petitionId}/inputs`, {
      method: "POST",
      body: JSON.stringify({ criterionKey, values }),
    }),

  /** "Keep anyway" on an upload that looked like the wrong kind of document. */
  acknowledgeDocCheck: async (petitionId: string, evidenceId: string) => {
    const { DOC_CHECKS_KEY } = await import("@/lib/documents/kinds");
    const inputs = await api.getInputs(petitionId);
    const stored = inputs[DOC_CHECKS_KEY] ?? {};
    const raw = stored[evidenceId];

    if (!raw) return;

    const check = { ...JSON.parse(raw), acknowledged: true };
    await api.saveInputs(petitionId, DOC_CHECKS_KEY, { ...stored, [evidenceId]: JSON.stringify(check) });
  },

  getDraft: (petitionId: string, criterionKey: string, taskId?: string) =>
    request<SectionDraft | null>(
      taskId
        ? `/api/petitions/${petitionId}/criteria/${criterionKey}/draft?task=${encodeURIComponent(taskId)}`
        : `/api/petitions/${petitionId}/criteria/${criterionKey}/draft`,
    ),

  runTask: (
    petitionId: string,
    criterionKey: string,
    body?: { taskId?: string; scope?: "task" | "section" | "all" },
  ) =>
    request<{
      draft: SectionDraft;
      results: { taskId: string; criterionKey: string; status: string }[];
    }>(`/api/petitions/${petitionId}/criteria/${criterionKey}/draft`, {
      method: "POST",
      body: JSON.stringify(body ?? {}),
    }),

  researchPlan: (petitionId: string, criterionKey: string, kind?: string) =>
    request<{
      provider: string;
      selected: {
        journal: string;
        frequency: number;
        candidateUrl: string | null;
        alreadyResearched: boolean;
      }[];
      deferred: { journal: string; frequency: number }[];
    }>(`/api/petitions/${petitionId}/criteria/${criterionKey}/research`, {
      method: "POST",
      body: JSON.stringify({ kind }),
    }),

  /** Start the publication pipeline; resolves when the run finishes. */
  startPipeline: (petitionId: string) =>
    request<{ running: boolean; status: PipelineStatus }>(
      `/api/petitions/${petitionId}/pipeline`,
      { method: "POST", body: "{}", keepalive: true },
    ),

  getPipeline: (petitionId: string) =>
    request<{ running: boolean; status: PipelineStatus | null }>(
      `/api/petitions/${petitionId}/pipeline`,
    ),

  rankingAction: (
    petitionId: string,
    rowId: string,
    body:
      | { action: "csv"; csv: string; category?: string; issn?: string }
      | { action: "manual"; category: string; year: string; rank: number; total: number }
      | { action: "attach"; evidenceItemId: string; category: string; year: string },
  ) =>
    request<EvidenceRow>(`/api/petitions/${petitionId}/rankings/${rowId}`, {
      method: "POST",
      body: JSON.stringify(body),
    }),

  approveSource: (
    petitionId: string,
    input: {
      criterionKey: string;
      journalName: string;
      url: string;
      pageTitle: string;
      quote: string;
      emphasisPhrase: string | null;
    },
  ) =>
    request<EvidenceItem>(`/api/petitions/${petitionId}/research-source`, {
      method: "POST",
      body: JSON.stringify(input),
    }),
};
