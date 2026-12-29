"use client";

import Link from "next/link";
import { useState } from "react";
import { useI18n } from "@/lib/i18n/context";
import { exhibitListBlock, type AssembledPetition } from "@/lib/documents/assemble";
import { BlockList } from "@/components/PreviewRenderer";

/**
 * Review + export. The petition is fully resolved by the server assembler
 * (exhibit, table and section numbers already in the text), so this renders
 * the letter in final order and triggers downloads. A draft can always be
 * exported; open items ("[needs input]", missing PDFs) are listed above.
 */
export function AssembleView({
  petitionId,
  petition,
  canExport,
}: {
  petitionId: string;
  petition: AssembledPetition;
  canExport: boolean;
}) {
  const { t } = useI18n();
  const [downloading, setDownloading] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const download = async (format: "pdf" | "docx" | "exhibits") => {
    setDownloading(format);
    setError(null);

    try {
      const res = await fetch(`/api/petitions/${petitionId}/assemble?format=${format}`, {
        method: "POST",
      });

      if (!res.ok) {
        const payload = await res.json().catch(() => null);
        setError(payload?.error?.message && payload.error.message !== "cannot_export" ? payload.error.message : t("assemble.unresolved"));

        return;
      }

      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = format === "exhibits" ? "exhibits.pdf" : `petition.${format}`;
      link.click();
      URL.revokeObjectURL(url);
    } finally {
      setDownloading(null);
    }
  };

  const { cover } = petition;
  const blockers: string[] = [];
  const canDownload = petition.sections.length > 0;

  if (petition.needsInputCount > 0) {
    blockers.push(
      `${petition.needsInputCount} “[needs input]” placeholder${petition.needsInputCount === 1 ? "" : "s"} left in the letter.`,
    );
  }

  if (petition.unresolvedCitationCount > 0) {
    blockers.push(
      `${petition.unresolvedCitationCount} citation${petition.unresolvedCitationCount === 1 ? "" : "s"} point to missing evidence or tables.`,
    );
  }

  if (petition.sections.length === 0) {
    blockers.push("No sections have content yet.");
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold text-ink">{t("assemble.title")}</h1>
        <p className="mt-1 text-sm text-ink-soft">{t("assemble.body")}</p>
        <p className="mt-1 text-xs text-ink-faint">{t("assemble.englishOnly")}</p>
      </div>

      <div className="card space-y-2 p-4">
        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            className="btn-primary"
            onClick={() => download("pdf")}
            disabled={!canDownload || downloading !== null}
          >
            {downloading === "pdf" ? t("common.loading") : t("assemble.exportPdf")}
          </button>
          <button
            type="button"
            className="btn-secondary"
            onClick={() => download("docx")}
            disabled={!canDownload || downloading !== null}
          >
            {downloading === "docx" ? t("common.loading") : t("assemble.exportDocx")}
          </button>
          <button
            type="button"
            className="btn-secondary"
            onClick={() => download("exhibits")}
            disabled={petition.exhibitIndex.length === 0 || downloading !== null}
            title="All exhibit PDFs in exhibit order, merged into one file with numbered pages"
          >
            {downloading === "exhibits" ? t("common.loading") : t("assemble.exportExhibits")}
          </button>
          {canExport ? (
            <span className="text-sm text-emerald-600">{t("assemble.ready")}</span>
          ) : canDownload ? (
            <span className="text-sm text-amber-800">You can download a draft now; the open items below show in it.</span>
          ) : null}
        </div>
        {blockers.length > 0 ? (
          <ul className="list-disc space-y-0.5 pl-5 text-sm text-amber-800">
            {blockers.map((blocker) => (
              <li key={blocker}>{blocker}</li>
            ))}
            <li>
              Fill in your details in{" "}
              <Link className="underline" href={`/petitions/${petitionId}/record`}>
                Your record
              </Link>{" "}
              and the section agents to finish them.
            </li>
          </ul>
        ) : null}
        {error ? <p className="text-sm text-red-600">{error}</p> : null}
      </div>

      {petition.warnings.length > 0 ? (
        <div className="card p-4">
          <h3 className="mb-2 text-sm font-semibold text-ink">{t("workspace.cautions")}</h3>
          <ul className="space-y-1 text-sm">
            {petition.warnings.map((warning, index) => (
              <li
                key={index}
                className={
                  warning.level === "critical"
                    ? "text-red-600"
                    : warning.level === "caution"
                      ? "text-amber-700"
                      : "text-ink-soft"
                }
              >
                {warning.message}
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      {/* The letter as it will print: same fonts, sizes, colors and layout as the PDF. */}
      <article className="mx-auto max-w-[816px] space-y-8 bg-white [&_h2]:[text-wrap:wrap] [&_h3]:[text-wrap:wrap] [&_h4]:[text-wrap:wrap] px-6 py-10 font-letter text-[14.7px] leading-[1.32] text-[#2c2e35] shadow-[0_1px_3px_rgba(0,0,0,0.12)] ring-1 ring-stone-200 sm:px-[75px] sm:py-[83px]">
        {/* Cover letter */}
        <section className="space-y-4">
          <div>
            {cover.letterhead.slice(0, -1).map((line, index) => (
              <p key={index}>{line}</p>
            ))}
            <p className="mt-4">{cover.letterhead[cover.letterhead.length - 1]}</p>
          </div>
          <div>
            {cover.addressee.map((line, index) => (
              <p key={index}>{line}</p>
            ))}
          </div>
          <div className="font-bold">
            {cover.reference.map((line) => (
              <p key={line.label}>
                {line.label}: {line.value}
              </p>
            ))}
          </div>
          <div className="space-y-2">
            <p>{cover.salutation}</p>
            <BlockList blocks={cover.body} italicTerms={petition.italicTerms} />
          </div>
        </section>

        {/* Table of contents */}
        <section>
          <h2 className="mb-4 text-center text-[24px] font-bold text-[#00b9f2]">Table of Contents</h2>
          <ol className="space-y-1 text-[14px]">
            {petition.toc.map((entry, index) =>
              !entry.label && /^Part \d/.test(entry.title) ? (
                <li key={index} className="pb-2 pt-4 text-center text-[24px] font-bold text-[#00b9f2]">
                  {entry.title}
                </li>
              ) : (
                <li
                  key={index}
                  className={
                    entry.level === 1
                      ? "mt-2 font-bold text-[#0e3692]"
                      : entry.level === 2
                        ? "pl-4 font-bold italic"
                        : "pl-8 font-bold"
                  }
                >
                  {entry.label ? <span className="mr-1">{entry.label}</span> : null}
                  {entry.title}
                </li>
              ),
            )}
          </ol>
        </section>

        {petition.sections.map((section) => (
          <section key={section.criterionKey} className="space-y-3">
            {section.partHeading ? (
              <h2 className="pb-2 pt-4 text-center text-[24px] font-bold text-[#00b9f2]">{section.partHeading}</h2>
            ) : null}
            <h2 className="text-left text-[16px] font-bold text-[#0e3692]">
              ({section.label}) {section.title}
              {section.basisCitation ? <> [{section.basisCitation}]</> : null}
            </h2>
            <BlockList blocks={section.blocks} italicTerms={petition.italicTerms} />
          </section>
        ))}

        <section className="space-y-2">
          <h2 className="text-[16px] font-bold text-[#0e3692]">Conclusion</h2>
          <BlockList blocks={petition.conclusion} italicTerms={petition.italicTerms} />
        </section>

        <section className="space-y-2">
          <h2 className="text-[16px] font-bold text-[#0e3692]">Acknowledgements</h2>
          <BlockList blocks={petition.acknowledgements} italicTerms={petition.italicTerms} />
        </section>

        {petition.appendices.map((appendix) => (
          <section key={appendix.title} className="space-y-2">
            <h2 className="text-[16px] font-bold text-[#0e3692]">{appendix.title}</h2>
            <BlockList blocks={appendix.blocks} italicTerms={petition.italicTerms} />
          </section>
        ))}

        <section>
          <h2 className="text-[16px] font-bold text-[#0e3692]">Exhibits</h2>
          <div className="mt-2">
            <BlockList blocks={[exhibitListBlock(petition)]} italicTerms={petition.italicTerms} />
          </div>
          {petition.exhibitPages ? null : (
            <p className="mt-2 font-sans text-xs text-ink-faint">
              Page numbers (Pg.no) in the exhibit bundle are added when you export the letter or download the exhibit bundle.
            </p>
          )}
        </section>

        <p className="border-t border-stone-200 pt-3 text-center text-[13.3px] text-[#868991]">{petition.footer}</p>
      </article>
    </div>
  );
}
