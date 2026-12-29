"use client";

import { useCallback, useEffect, useState } from "react";
import { InfoTip } from "@/components/InfoTip";
import type { SavedArgument } from "@/lib/drafting/argument/slots";

interface SlotView {
  id: string;
  taskId: string;
  label: string;
  facts: string[];
  accepted: SavedArgument | null;
  stale: boolean;
}

interface Pending {
  text: string;
  model: string;
  problems: string[];
  edited: boolean;
}

async function call<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, { ...init, headers: { "Content-Type": "application/json" } });
  const body = (await response.json().catch(() => null)) as { ok?: boolean; data?: T; error?: { code?: string; message?: string } } | null;

  if (!response.ok || !body?.ok) {
    throw new Error(body?.error?.message ?? body?.error?.code ?? "request_failed");
  }

  return body.data as T;
}

/**
 * "Why this matters" paragraphs drafted by Claude from the facts in the
 * record. Each draft is checked (no outside facts, numbers or quotations, no
 * overclaiming) and only goes into the letter once the user accepts it; the
 * fixed template wording is used otherwise.
 */
export function ArgumentPanel({
  petitionId,
  criterionKey,
  taskId,
  onChanged,
}: {
  petitionId: string;
  criterionKey: string;
  /** Show only this part's slots (part view), or all of the section's. */
  taskId?: string;
  onChanged: () => void;
}) {
  const [slots, setSlots] = useState<SlotView[] | null>(null);
  const [aiAvailable, setAiAvailable] = useState(false);
  const [pending, setPending] = useState<Record<string, Pending>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const base = `/api/petitions/${petitionId}/arguments`;

  const refresh = useCallback(async () => {
    const data = await call<{ aiAvailable: boolean; slots: SlotView[] }>(`${base}?criterionKey=${criterionKey}`);
    setAiAvailable(data.aiAvailable);
    setSlots(data.slots);
  }, [base, criterionKey]);

  useEffect(() => {
    void refresh().catch(() => setSlots([]));
  }, [refresh]);

  const visible = (slots ?? []).filter((slot) => !taskId || slot.taskId === taskId);

  if (visible.length === 0) {
    return null;
  }

  const post = (body: Record<string, unknown>) =>
    call<Record<string, unknown>>(base, { method: "POST", body: JSON.stringify({ criterionKey, ...body }) });

  const draft = async (slot: SlotView) => {
    setBusy(slot.id);
    setError(null);

    try {
      const data = (await post({ slotId: slot.id, action: "draft" })) as { text: string; model: string; check: { problems: string[] } };
      setPending((prev) => ({ ...prev, [slot.id]: { text: data.text, model: data.model, problems: data.check.problems, edited: false } }));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Claude could not draft this paragraph.");
    } finally {
      setBusy(null);
    }
  };

  const accept = async (slot: SlotView) => {
    const draftText = pending[slot.id];

    if (!draftText) {
      return;
    }

    setBusy(slot.id);
    setError(null);

    try {
      await post({ slotId: slot.id, action: "save", text: draftText.text, origin: draftText.edited ? "edited" : "ai", model: draftText.model });
      setPending((prev) => {
        const next = { ...prev };
        delete next[slot.id];
        return next;
      });
      await refresh();
      onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save.");
    } finally {
      setBusy(null);
    }
  };

  const remove = async (slot: SlotView) => {
    setBusy(slot.id);

    try {
      await post({ slotId: slot.id, action: "remove" });
      await refresh();
      onChanged();
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="card space-y-4 p-4 text-sm">
      <div className="flex items-center gap-2">
        <h4 className="font-medium text-ink">Reasoning paragraphs</h4>
        <InfoTip text="The reference letter explains why each piece of evidence meets the standard. Claude can draft that paragraph using only the facts listed below. Elpis checks every draft: no facts, numbers or quotations that are not in your record, and no overclaiming. Nothing goes into the letter until you accept it." />
      </div>
      {!aiAvailable ? (
        <p className="text-xs text-ink-faint">
          Drafting with Claude is off. Add an Anthropic API key and set AI_PROVIDER=anthropic in .env.local to turn it on. The letter uses its standard wording meanwhile.
        </p>
      ) : null}
      {visible.map((slot) => {
        const draftText = pending[slot.id];

        return (
          <div key={slot.id} className="space-y-2 rounded-lg border border-stone-200 p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="font-medium text-ink">{slot.label}</p>
              {slot.accepted ? (
                <span className="badge bg-emerald-50 text-emerald-800">
                  {slot.accepted.origin === "ai" ? "Claude-drafted · checked · in the letter" : "Your wording · checked · in the letter"}
                </span>
              ) : slot.stale ? (
                <span className="badge bg-amber-50 text-amber-800">Your record changed: draft again</span>
              ) : (
                <span className="badge bg-slate-100 text-ink-faint">Standard wording</span>
              )}
            </div>
            <details className="text-xs text-ink-soft">
              <summary className="cursor-pointer">Facts it may use ({slot.facts.length})</summary>
              <ul className="mt-1 list-disc space-y-0.5 pl-4">
                {slot.facts.map((fact) => (
                  <li key={fact}>{fact}</li>
                ))}
              </ul>
            </details>
            {slot.accepted && !draftText ? <p className="rounded-md bg-slate-50 p-2 text-ink">{slot.accepted.text}</p> : null}
            {draftText ? (
              <div className="space-y-2">
                <textarea
                  className="input min-h-[110px] text-sm"
                  value={draftText.text}
                  onChange={(event) =>
                    setPending((prev) => ({ ...prev, [slot.id]: { ...draftText, text: event.target.value, edited: true, problems: [] } }))
                  }
                />
                {draftText.problems.length > 0 ? (
                  <p className="text-xs text-red-700">Not usable yet: {draftText.problems.join(" ")}</p>
                ) : (
                  <p className="text-xs text-emerald-700">Checked against your record. Read it, edit if needed, then accept.</p>
                )}
              </div>
            ) : null}
            <div className="flex flex-wrap gap-2">
              {aiAvailable ? (
                <button type="button" className="btn-secondary px-3 py-1 text-xs" disabled={busy !== null} onClick={() => void draft(slot)}>
                  {busy === slot.id && !draftText ? "Drafting…" : slot.accepted || draftText ? "Draft again with Claude" : "Draft with Claude"}
                </button>
              ) : null}
              {draftText ? (
                <button type="button" className="btn-primary px-3 py-1 text-xs" disabled={busy !== null} onClick={() => void accept(slot)}>
                  Accept for the letter
                </button>
              ) : null}
              {slot.accepted ? (
                <button type="button" className="text-xs text-ink-faint hover:text-red-600" disabled={busy !== null} onClick={() => void remove(slot)}>
                  Use standard wording instead
                </button>
              ) : null}
            </div>
          </div>
        );
      })}
      {error ? <p className="text-xs text-red-700">{error}</p> : null}
    </div>
  );
}
