"use client";

import { useMemo } from "react";
import { useParams } from "next/navigation";
import type { DraftBlock, EvidenceItem, RenderFigure, TextRun } from "@/lib/types";
import { italicizeTerms, resolveForPreview } from "@/lib/documents/assemble";
import type { ExhibitMap } from "@/lib/exhibits/engine";
import { renderChartSvg } from "@/lib/figures/charts";
import { api } from "@/lib/api/client";
import { openEvidence } from "@/components/evidence/open";

/**
 * Render draft blocks exactly as they will appear in the final petition,
 * resolving exhibit, table and ordinal references live with the same rules
 * the server assembler uses, so the preview is faithful.
 */
export function PreviewRenderer({
  blocks,
  evidence,
  inputs,
  letterExhibits,
  italicTerms,
}: {
  blocks: DraftBlock[];
  evidence: EvidenceItem[];
  inputs?: Record<string, Record<string, string>>;
  /** The whole letter's exhibit numbering, so the preview shows filed numbers. */
  letterExhibits?: ExhibitMap;
  /** Journal titles set in italics, as in the letter. */
  italicTerms?: string[];
}) {
  const resolved = useMemo(
    () => resolveForPreview(blocks, evidence, inputs, letterExhibits),
    [blocks, evidence, inputs, letterExhibits],
  );

  return <BlockList blocks={resolved} italicTerms={italicTerms} />;
}

/** Render blocks whose references are already resolved, styled like the letter. */
export function BlockList({ blocks, italicTerms }: { blocks: DraftBlock[]; italicTerms?: string[] }) {
  return (
    // Same typeface, size and colors as the exported letter (pdf.ts): Crimson Text
    // 11 pt ≈ 14.7 px, justified, ink #2c2e35.
    <div className="max-w-none space-y-2 text-justify font-letter [&_h2]:[text-wrap:wrap] [&_h3]:[text-wrap:wrap] [&_h4]:[text-wrap:wrap] text-[14.7px] leading-[1.32] text-[#2c2e35]">
      {blocks.map((block, index) => (
        <BlockView key={index} block={block} terms={italicTerms} />
      ))}
    </div>
  );
}

export function Runs({ runs }: { runs: TextRun[] }) {
  const params = useParams<{ id?: string }>();
  const petitionId = params?.id;

  return (
    <>
      {runs.map((run, index) => {
        const className = [
          run.bold ? "font-bold" : "",
          run.italic ? "italic" : "",
          run.text.includes("\n") ? "whitespace-pre-line" : "",
          // Exhibit references in blue, table/figure references in red (as in the letter).
          run.exhibitRef && run.exhibitRef.length > 0 ? "text-[#0000ff]" : "",
          run.refKind ? "text-[#c00000]" : "",
        ]
          .filter(Boolean)
          .join(" ");

        // An exhibit reference opens its PDF (the first exhibit of a range).
        const firstExhibit = run.exhibitRef?.[0];

        if (firstExhibit && petitionId && run.text.trim()) {
          return (
            <button
              key={index}
              type="button"
              className={`${className} cursor-pointer underline-offset-2 hover:underline`}
              title="Open this exhibit"
              onClick={() => void openEvidence(petitionId, firstExhibit)}
            >
              {run.text}
            </button>
          );
        }

        return (
          <span key={index} className={className || undefined}>
            {run.text}
          </span>
        );
      })}
    </>
  );
}

function BlockView({ block, terms }: { block: DraftBlock; terms?: string[] }) {
  const params = useParams<{ id?: string }>();

  if (block.kind === "heading") {
    const Tag = (`h${block.level}` as unknown) as keyof JSX.IntrinsicElements;
    const item = block.label ? /\d\)$/.test(block.label) : false;

    return (
      <Tag
        className={`pt-2 text-left font-letter font-bold text-[#2c2e35] ${
          block.label && !item ? "text-[16px] italic" : "text-[14.7px]"
        }`}
      >
        {block.label ? <span className="mr-1.5">{block.label}</span> : null}
        {block.label ? block.text : <Runs runs={italicizeTerms([{ text: block.text }], terms)} />}
      </Tag>
    );
  }

  if (block.kind === "paragraph") {
    const runs = <Runs runs={italicizeTerms(block.runs, terms)} />;

    if (block.aside && params?.id) {
      return (
        <div className="flex items-center gap-4">
          {/* eslint-disable-next-line @next/next/no-img-element -- private, authenticated image route */}
          <img
            src={api.figureUrl(params.id, block.aside.storagePath)}
            alt=""
            className="max-h-28 w-36 shrink-0 object-contain"
          />
          <p className="border-l border-stone-300 pl-4">{runs}</p>
        </div>
      );
    }

    if (block.icon === "approved") {
      return (
        <div className="flex items-center gap-4">
          <p className="flex-1 text-left">{runs}</p>
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#00b9f2] text-lg font-bold text-white" aria-hidden>
            ✓
          </span>
        </div>
      );
    }

    return <p>{runs}</p>;
  }

  if (block.kind === "pullquote") {
    // The letter's display pull quote between two navy rules, quote marks in cyan.
    const quote = block.runs.map((run) => run.text).join("").trim().replace(/^[“"]\s*|\s*[”"]$/g, "");

    return (
      <blockquote className="mx-3 my-5 border-y-2 border-[#0e3692] px-6 py-3 text-center font-letter-display text-[22.5px] leading-snug text-[#0e3692]">
        <span className="text-[#00b9f2]">“</span>
        {quote}
        <span className="text-[#00b9f2]">”</span>
      </blockquote>
    );
  }

  if (block.kind === "bullets") {
    return (
      <ul className="list-disc space-y-1 pl-6">
        {block.items.map((item, index) => (
          <li key={index}>
            <Runs runs={italicizeTerms(item, terms)} />
          </li>
        ))}
      </ul>
    );
  }

  if (block.kind === "figure") {
    return <FigureView figure={block.figure} />;
  }

  // Navy header row and zebra rows, as in the letter.
  return (
    <div className="overflow-x-auto">
      {block.table.caption ? (
        <p className="mb-1 text-left text-[14.7px] font-bold text-[#2c2e35]">
          <Runs runs={italicizeTerms([{ text: block.table.caption }], terms)} />
        </p>
      ) : null}
      <table className="w-full border-collapse border-b border-[#bec2c8] text-left text-[13.3px] leading-snug">
        <thead>
          <tr className="bg-[#001f5f] text-white">
            {block.table.headers.map((header, index) => (
              <th key={index} className="px-2 py-1 text-center font-bold">
                {header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {block.table.rows.map((row, rowIndex) => (
            <tr key={rowIndex} className={rowIndex % 2 === 1 ? "bg-[#e2e2e3]" : ""}>
              {row.map((cell, cellIndex) => (
                <td key={cellIndex} className="px-2 py-1 align-top">
                  <Runs runs={italicizeTerms(cell, terms)} />
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function FigureView({ figure }: { figure: RenderFigure }) {
  const params = useParams<{ id?: string }>();
  // Chart SVG is generated from escaped record values (see escapeXml).
  const svg = useMemo(() => (figure.chart ? renderChartSvg(figure.chart).svg : null), [figure.chart]);

  return (
    <figure className="my-4 space-y-2">
      {svg ? (
        <div className="overflow-hidden rounded border border-stone-200 [&>svg]:h-auto [&>svg]:w-full" dangerouslySetInnerHTML={{ __html: svg }} />
      ) : figure.image && params?.id ? (
        // eslint-disable-next-line @next/next/no-img-element -- private, authenticated image route
        <img
          src={api.figureUrl(params.id, figure.image.storagePath)}
          alt={figure.caption}
          className="mx-auto max-h-[480px] max-w-full rounded border border-stone-200 object-contain"
        />
      ) : null}
      <figcaption className="text-left text-[14.7px] italic text-[#2c2e35]">
        {/^Figure \d+:/.test(figure.caption) ? (
          <>
            <span className="font-bold">{figure.caption.split(":")[0]}:</span>
            {figure.caption.slice(figure.caption.indexOf(":") + 1)}
          </>
        ) : (
          figure.caption
        )}
      </figcaption>
    </figure>
  );
}
