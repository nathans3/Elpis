"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

/** Creates the fictional full-size sample petition and opens it. */
export function LoadSampleButton() {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);

  const load = async () => {
    setBusy(true);
    setError(false);

    try {
      const res = await fetch("/api/petitions/sample", { method: "POST" });

      if (!res.ok) {
        throw new Error("failed");
      }

      const body = (await res.json()) as { data?: { id: string }; id?: string };
      const id = body.data?.id ?? body.id;
      router.push(`/petitions/${id}/assemble`);
      router.refresh();
    } catch {
      setError(true);
      setBusy(false);
    }
  };

  return (
    <div>
      <button type="button" onClick={() => void load()} disabled={busy} className="btn-secondary">
        {busy ? "Building the sample…" : "Open the sample petition"}
      </button>
      {error ? <p className="mt-2 text-[14px] text-red-600">The sample could not be created. Please try again.</p> : null}
    </div>
  );
}
