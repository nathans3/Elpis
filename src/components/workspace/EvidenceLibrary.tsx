"use client";

import { PagesToSavePanel } from "./PagesToSavePanel";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useI18n } from "@/lib/i18n/context";
import { api } from "@/lib/api/client";
import { getCriterion } from "@/lib/criteria/registry";
import { assembleLetter } from "@/lib/documents/letter";
import { suggestExhibitTitles } from "@/lib/exhibits/titles";
import { EVIDENCE_GROUPS, groupEvidence } from "@/lib/exhibits/groups";
import { resolveApplicantRecord, toApplicantProfile } from "@/lib/records/profile";
import type { EvidenceItem, EvidenceRow } from "@/lib/types";
import { EvidenceUpload } from "./EvidenceUpload";

export function EvidenceLibrary({
  petitionId,
  userProfile = null,
}: {
  petitionId: string;
  userProfile?: { fullName?: string; field?: string } | null;
}) {
  const { t } = useI18n();
  const [evidence, setEvidence] = useState<EvidenceItem[]>([]);
  const [rows, setRows] = useState<EvidenceRow[]>([]);
  const [inputs, setInputs] = useState<Record<string, Record<string, string>>>({});
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    const [items, allRows, allInputs] = await Promise.all([
      api.listEvidence(petitionId),
      api.listRows(petitionId),
      api.getInputs(petitionId),
    ]);
    setEvidence(items);
    setRows(allRows);
    setInputs(allInputs);
    setLoading(false);
  }, [petitionId]);

  useEffect(() => {
    void load();
  }, [load]);

  // Exhibit numbers follow the letter: first citation order. Uncited files
  // stay in the library but are not exhibits (and are left out of the bundle).
  const letterNumbers = useMemo(() => {
    const letter = assembleLetter({
      title: "",
      applicant: toApplicantProfile(resolveApplicantRecord(inputs, userProfile)),
      inputs,
      rows,
      evidence,
    });

    return new Map(letter.exhibitIndex.map((exhibit) => [exhibit.evidenceItemId, exhibit.number]));
  }, [evidence, inputs, rows]);

  const listed = useMemo(
    () =>
      evidence
        .filter((item) => item.deletedAt === null)
        .sort((a, b) => {
          const na = letterNumbers.get(a.id) ?? Number.POSITIVE_INFINITY;
          const nb = letterNumbers.get(b.id) ?? Number.POSITIVE_INFINITY;

          return na !== nb ? na - nb : a.orderIndex - b.orderIndex;
        }),
    [evidence, letterNumbers],
  );
  const uncited = listed.filter((item) => !letterNumbers.has(item.id)).length;
  // Grouped by the part of the petition each document belongs to.
  const groups = useMemo(() => groupEvidence(evidence, rows, inputs), [evidence, rows, inputs]);
  const sections = EVIDENCE_GROUPS.map((group) => ({ ...group, items: listed.filter((item) => (groups.get(item.id) ?? "other") === group.key) })).filter(
    (group) => group.items.length > 0,
  );

  // Reference-style titles from the record citing each document.
  const suggestions = useMemo(() => suggestExhibitTitles({ rows, inputs, evidence, userProfile }), [evidence, inputs, rows, userProfile]);
  const pending = listed.filter((item) => {
    const suggested = suggestions.get(item.id);

    return suggested !== undefined && suggested !== item.title;
  });
  const [renaming, setRenaming] = useState(false);

  const applyTitles = async (ids: string[]) => {
    setRenaming(true);

    try {
      for (const id of ids) {
        const title = suggestions.get(id);

        if (title) {
          await api.renameEvidence(petitionId, id, title.slice(0, 300));
        }
      }

      await load();
    } finally {
      setRenaming(false);
    }
  };

  const rename = async (id: string, currentTitle: string) => {
    const next = window.prompt(t("common.rename"), currentTitle);

    if (!next || next.trim() === currentTitle) {
      return;
    }

    await api.renameEvidence(petitionId, id, next.trim());
    void load();
  };

  const remove = async (id: string) => {
    if (!window.confirm(t("evidence.library.confirmDelete"))) {
      return;
    }

    await api.deleteEvidence(petitionId, id);
    void load();
  };

  const preview = async (id: string) => {
    try {
      const { url } = await api.evidenceUrl(petitionId, id);
      window.open(url, "_blank", "noopener");
    } catch {
      window.alert("No file to preview.");
    }
  };

  if (loading) {
    return <p className="text-sm text-ink-faint">{t("common.loading")}</p>;
  }

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-semibold text-ink">
          {t("evidence.library.title")}
        </h1>
        <EvidenceUpload petitionId={petitionId} onUploaded={() => load()} />
      </div>

      <PagesToSavePanel petitionId={petitionId} onChanged={() => load()} />

      {evidence.length === 0 ? (
        <p className="rounded-lg border border-dashed border-slate-300 bg-white px-4 py-10 text-center text-sm text-ink-faint">
          {t("evidence.library.empty")}
        </p>
      ) : (
        <div className="space-y-2">
        {pending.length > 0 ? (
          <div className="card flex flex-wrap items-center justify-between gap-3 p-4 text-sm">
            <p className="text-ink-soft">
              {pending.length} {pending.length === 1 ? "document has" : "documents have"} a suggested exhibit title in the reference
              style (e.g. “Publication #3 - Microbiology, 2008”), based on where your record uses {pending.length === 1 ? "it" : "them"}.
            </p>
            <button
              type="button"
              className="btn-primary px-3 py-1.5 text-xs"
              onClick={() => void applyTitles(pending.map((item) => item.id))}
              disabled={renaming}
            >
              {renaming ? t("common.loading") : "Use all suggested titles"}
            </button>
          </div>
        ) : null}
        <p className="text-sm text-ink-soft">
          Exhibits are numbered in the order the letter first cites them, as in the reference petition.
          {uncited > 0
            ? ` ${uncited} ${uncited === 1 ? "file is" : "files are"} not cited yet, so ${uncited === 1 ? "it is" : "they are"} not an exhibit and ${uncited === 1 ? "is" : "are"} left out of the exhibit bundle.`
            : ""}
        </p>
        {sections.map((section) => (
        <section key={section.key} className="space-y-2 pt-3">
          <h2 className="flex items-baseline gap-2 text-sm font-semibold text-ink">
            {section.label}
            <span className="text-xs font-normal text-ink-faint">
              {section.items.length} {section.items.length === 1 ? "document" : "documents"}
            </span>
          </h2>
        <div className="card divide-y divide-slate-100">
          {section.items.map((item) => {
            const number = letterNumbers.get(item.id);

            return (
              <div key={item.id} className="flex items-center gap-3 px-4 py-3">
                {number ? (
                  <span className="badge bg-brand-50 text-brand-700">Exhibit {number}</span>
                ) : (
                  <span className="badge bg-stone-100 text-ink-faint">Not cited</span>
                )}
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium text-ink">
                    {item.title}
                  </p>
                  {suggestions.get(item.id) && suggestions.get(item.id) !== item.title ? (
                    <p className="flex flex-wrap items-center gap-2 text-xs text-brand-700">
                      <span className="truncate">Suggested: {suggestions.get(item.id)}</span>
                      <button
                        type="button"
                        className="underline"
                        onClick={() => void applyTitles([item.id])}
                        disabled={renaming}
                      >
                        Use
                      </button>
                    </p>
                  ) : null}
                  <p className="text-xs text-ink-faint">
                    {t(`evidence.library.source.${item.source}`)}
                    {item.criterionKeys.length > 0
                      ? ` · ${item.criterionKeys
                          .map((key) => {
                            const c = getCriterion(key.split(":")[0] ?? key);

                            return c ? t(c.titleKey) : key;
                          })
                          .join(", ")}`
                      : ""}
                  </p>
                </div>
                <div className="flex items-center gap-1 text-xs">
                  {item.storagePath ? (
                    <button
                      type="button"
                      className="btn-ghost px-2 py-1"
                      onClick={() => preview(item.id)}
                    >
                      {t("common.preview")}
                    </button>
                  ) : null}
                  <button
                    type="button"
                    className="btn-ghost px-2 py-1"
                    onClick={() => rename(item.id, item.title)}
                  >
                    {t("common.rename")}
                  </button>
                  <button
                    type="button"
                    className="btn-ghost px-2 py-1 text-red-600"
                    onClick={() => remove(item.id)}
                  >
                    {t("common.delete")}
                  </button>
                </div>
              </div>
            );
          })}
        </div>
        </section>
        ))}
        </div>
      )}
    </div>
  );
}
