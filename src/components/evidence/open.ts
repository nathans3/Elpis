"use client";

import { api } from "@/lib/api/client";

/** Open an uploaded PDF in a new tab (a short-lived signed link). */
export async function openEvidence(petitionId: string, evidenceId: string) {
  // Open the tab first so popup blockers allow it, then point it at the file.
  const tab = window.open("", "_blank");

  try {
    const { url } = await api.evidenceUrl(petitionId, evidenceId);

    if (tab) {
      tab.location.href = url;
    } else {
      window.location.assign(url);
    }
  } catch {
    // A researched source without a stored PDF opens its web page instead.
    const item = await api
      .listEvidence(petitionId)
      .then((items) => items.find((entry) => entry.id === evidenceId))
      .catch(() => undefined);
    const source = item?.researchMeta?.sourceUrl;

    if (source && tab) {
      tab.location.href = source;
    } else {
      tab?.close();
      window.alert("This PDF could not be opened.");
    }
  }
}

