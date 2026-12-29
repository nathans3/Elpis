"use client";

import { useCallback, useEffect, useState } from "react";
import { api } from "@/lib/api/client";
import { UPLOAD_ELSEWHERE, type PageRequest } from "@/lib/research/page-request-types";
import { EvidenceChooser } from "@/components/evidence/EvidenceChooser";

/**
 * "Pages for you to save": official pages Elpis found but could not file
 * itself (the site blocks automated access, shows a sign-in wall, or the page
 * could not be found). Open the page, save it as a PDF (browser → Print →
 * Save as PDF) and add it here: Elpis checks the sentences it needs in your
 * PDF and files them as if it had printed the page itself.
 */
export function PagesToSavePanel({ petitionId, criterion, refreshKey, onChanged }: { petitionId: string; criterion?: string; refreshKey?: number; onChanged?: () => void }) {
  const [requests, setRequests] = useState<PageRequest[]>([]);
  const [choosing, setChoosing] = useState<PageRequest | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [showDone, setShowDone] = useState(false);

  const load = useCallback(async () => {
    try {
      setRequests(await api.pagesToSave(petitionId));
    } catch {
      setRequests([]);
    }
  }, [petitionId]);

  useEffect(() => {
    void load();
  }, [load, refreshKey]);

  const mine = requests.filter((request) => !criterion || request.criterion === criterion);
  const open = mine.filter((request) => request.status === "open" || request.status === "not_found");
  const done = mine.filter((request) => request.status === "done");

  if (open.length === 0 && done.length === 0) return null;

  const saved = async (request: PageRequest, evidenceItemId: string) => {
    setBusy(request.id);

    try {
      await api.savePage(petitionId, request.id, evidenceItemId);
      await load();
      onChanged?.();
    } finally {
      setBusy(null);
    }
  };

  const dismiss = async (request: PageRequest) => {
    setBusy(request.id);

    try {
      await api.dismissPage(petitionId, request.id);
      await load();
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="card space-y-3 p-4" id="pages-to-save">
      <div>
        <h4 className="font-medium text-ink">
          Pages for you to save{open.length > 0 ? <span className="ml-2 rounded-full bg-amber-100 px-2 py-0.5 text-xs text-amber-900">{open.length}</span> : null}
        </h4>
        <p className="text-xs text-ink-faint">
          Elpis found these pages but could not file them itself (the site blocks automated access, needs a sign-in, or the page could not be found). Open each one, save it as a PDF (browser → Print → Save as PDF) and add it here: Elpis checks the sentences it needs in your PDF and files them.
        </p>
      </div>
      {open.length > 0 ? (
        <ul className="divide-y divide-stone-100 rounded-lg ring-1 ring-stone-200">
          {open.map((request) => (
            <li key={request.id} className="flex flex-wrap items-start justify-between gap-3 px-3 py-2.5">
              <div className="min-w-0 max-w-2xl">
                <p className="text-sm font-medium text-ink">{request.title}</p>
                <p className="text-xs text-ink-faint">{request.why}</p>
                {request.status === "not_found" && request.note ? <p className="mt-1 text-xs text-amber-800">{request.note}</p> : null}
              </div>
              <div className="flex shrink-0 items-center gap-2 text-xs">
                <a href={request.url} target="_blank" rel="noopener noreferrer" className="btn-secondary px-2.5 py-1 text-xs">
                  Open page ↗
                </a>
                {UPLOAD_ELSEWHERE[request.kind] ? (
                  <a href={UPLOAD_ELSEWHERE[request.kind]!.anchor} className="btn-primary px-2.5 py-1 text-xs">
                    {UPLOAD_ELSEWHERE[request.kind]!.label}
                  </a>
                ) : (
                  <button type="button" className="btn-primary px-2.5 py-1 text-xs" disabled={busy === request.id} onClick={() => setChoosing(request)}>
                    {busy === request.id ? "Checking…" : "Add the PDF"}
                  </button>
                )}
                <button type="button" className="text-ink-faint hover:text-red-600" disabled={busy === request.id} onClick={() => void dismiss(request)}>
                  Dismiss
                </button>
              </div>
            </li>
          ))}
        </ul>
      ) : null}
      {done.length > 0 ? (
        <div>
          <button type="button" className="text-xs font-medium text-ink-soft hover:text-ink" onClick={() => setShowDone((value) => !value)} aria-expanded={showDone}>
            {showDone ? "▾" : "▸"} Saved and filed ({done.length})
          </button>
          {showDone ? (
            <ul className="mt-1 space-y-1 text-xs text-ink-soft">
              {done.map((request) => (
                <li key={request.id}>
                  ✓ {request.title} — {request.note}
                </li>
              ))}
            </ul>
          ) : null}
        </div>
      ) : null}
      <EvidenceChooser
        open={choosing !== null}
        onClose={() => setChoosing(null)}
        petitionId={petitionId}
        title={choosing ? `Saved page: ${choosing.title}` : "Saved page"}
        hint="Open the page, use the browser's Print → Save as PDF, then add that PDF here."
        tags={choosing ? [choosing.criterion, "pages:saved"] : []}
        onChosen={(item) => {
          const request = choosing;
          setChoosing(null);

          if (request) void saved(request, item.id);
        }}
      />
    </div>
  );
}
