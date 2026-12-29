"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

/**
 * Delete a petition after an explicit confirmation (cannot be undone). The
 * confirmation is shown on the card itself: browser pop-ups (window.confirm)
 * are silently blocked in some embedded browsers, which made Delete do nothing.
 */
export function DeletePetitionButton({ petitionId, title }: { petitionId: string; title: string }) {
  const router = useRouter();
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);

  const remove = async () => {
    setBusy(true);
    setError(false);

    try {
      const res = await fetch(`/api/petitions/${petitionId}`, { method: "DELETE" });

      if (!res.ok) {
        setError(true);
        return;
      }

      setConfirming(false);
      router.refresh();
    } catch {
      setError(true);
    } finally {
      setBusy(false);
    }
  };

  if (!confirming) {
    return (
      <button
        type="button"
        onClick={() => setConfirming(true)}
        className="relative z-10 rounded-full px-2.5 py-1 text-xs font-medium text-ink-faint transition hover:bg-red-50 hover:text-red-600"
        aria-label={`Delete ${title}`}
      >
        Delete
      </button>
    );
  }

  return (
    <div
      role="alertdialog"
      aria-label={`Delete ${title}?`}
      className="absolute inset-x-3 bottom-3 z-20 rounded-2xl border border-red-200 bg-white p-3 text-xs shadow-lg"
    >
      <p className="font-medium text-ink">Delete “{title}”?</p>
      <p className="mt-1 text-ink-faint">All its entries, uploaded documents and drafts are deleted. This cannot be undone.</p>
      {error ? <p className="mt-1 text-red-600">It could not be deleted. Please try again.</p> : null}
      <div className="mt-2 flex justify-end gap-2">
        <button type="button" className="rounded-full px-3 py-1 font-medium text-ink-soft hover:bg-stone-100" onClick={() => setConfirming(false)} disabled={busy}>
          Cancel
        </button>
        <button
          type="button"
          className="rounded-full bg-red-600 px-3 py-1 font-semibold text-white hover:bg-red-700 disabled:opacity-60"
          onClick={() => void remove()}
          disabled={busy}
        >
          {busy ? "Deleting…" : "Delete permanently"}
        </button>
      </div>
    </div>
  );
}
