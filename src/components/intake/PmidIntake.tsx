"use client";

import { useEffect, useRef, useState } from "react";
import { api, ApiError } from "@/lib/api/client";
import { normalizePmid } from "@/lib/validation/schemas";
import { InfoTip } from "@/components/InfoTip";
import { EvidenceField } from "@/components/evidence/EvidenceField";
import type { EvidenceItem } from "@/lib/types";
import { AUTHOR_ROLE_OPTIONS, authorRole, authorRoleLabel } from "@/lib/pipeline/author-role";
import type { DocCheck } from "@/lib/documents/kinds";
import type { PubmedLookup } from "@/app/api/pubmed/route";

type LookupAuthor = NonNullable<PubmedLookup["authors"]>[number];

/** One paper fetched from PubMed, waiting for the user to check it. */
export interface PmidCard {
  pmid: string;
  status: PubmedLookup["status"];
  values: { year: string; journal: string; title: string; author_position: string; author_role: string; author_count: string };
  years: string[];
  issns: string[];
  authors: LookupAuthor[];
  /** How sure Elpis was about the petitioner's place, and who else it could be. */
  confidence: "high" | "low" | "none";
  candidates: number[];
  /** The user chose their name / role themselves. */
  pickedByUser: boolean;
  roleEditedByUser: boolean;
  /** In PubMed Central: the PDF is attached automatically on save. */
  pmcid: string;
  /** Fields Elpis filled from PubMed (shown with a "PubMed" chip). */
  autofilled: string[];
  /** A PDF the user uploaded for this paper (uploaded straight away). */
  upload: { evidenceId: string; fileName: string; check: DocCheck | null } | null;
}

/** Fields of a card the user still has to fill or choose. */
export function cardBlanks(card: PmidCard): string[] {
  if (card.status !== "found") {
    return [];
  }

  return (["year", "journal", "title", "author_position"] as const).filter((field) => !card.values[field].trim());
}

/** "33087458, 32051327" / one per line / PubMed URLs -> PMIDs. */
export function parsePmidList(text: string): string[] {
  return [
    ...new Set(
      text
        .split(/[\s,;]+/)
        .map((token) => normalizePmid(token.replace(/^https?:\/\/pubmed\.ncbi\.nlm\.nih\.gov\//i, "").replace(/\/$/, "")))
        .filter(Boolean),
    ),
  ];
}

function roleFor(position: string, authors: LookupAuthor[], count: number): string {
  return authorRole(Number(position), authors, count) ?? "";
}

function toCard(found: PubmedLookup): PmidCard {
  const years = found.years ?? [];
  const authors = found.authors ?? [];
  const count = found.authorCount ?? authors.length;
  const match = found.match ?? { position: null, confidence: "none" as const, candidates: [] };
  // The closest author is filled in; when Elpis is not sure the card says so
  // and the dropdown stays open for the user to change it.
  const position = match.position ? String(match.position) : "";
  const values = {
    // Two years (online and print): cite the print year unless the user picks the other.
    year: years.length === 1 ? years[0]! : found.printYear && years.includes(found.printYear) ? found.printYear : "",
    journal: found.journal ?? "",
    title: found.title ?? "",
    author_position: position,
    author_role: position ? roleFor(position, authors, count) : "",
    author_count: count ? String(count) : "",
  };

  return {
    pmid: found.pmid,
    status: found.status,
    values,
    years,
    issns: found.issns ?? [],
    authors,
    confidence: match.confidence,
    candidates: match.candidates,
    pickedByUser: false,
    roleEditedByUser: false,
    pmcid: found.pmcid ?? "",
    autofilled: (["year", "journal", "title", "author_position", "author_role"] as const).filter((key) => values[key]),
    upload: null,
  };
}

/**
 * The publications step: the user pastes PMIDs (or Elpis brings them from the
 * CV), Elpis fetches each paper from PubMed, and every paper is shown for
 * checking. Elpis finds the petitioner among the authors when it can; the
 * picker appears only when it is not sure. Cells it could not fill are amber.
 */
export function PmidIntake({
  petitionId,
  cards,
  onCardsChange,
  text,
  onTextChange,
  petitionerName,
  onPetitionerNameChange,
  hints,
  existingPmids,
  fromCvCount,
  autoFetch = false,
  unfound = [],
  onAddUnfound,
}: {
  petitionId: string;
  cards: PmidCard[];
  onCardsChange: (cards: PmidCard[]) => void;
  /** The PMID box (kept by the wizard so it survives leaving the page). */
  text: string;
  onTextChange: (text: string) => void;
  petitionerName: string;
  /** Set when the petitioner's name is still missing. */
  onPetitionerNameChange: (name: string) => void;
  /** The petitioner's institutions, to tell apart authors with the same name. */
  hints: string[];
  /** PMIDs already saved, so they are not added twice. */
  existingPmids: string[];
  /** PMIDs in the box that came from the CV. */
  fromCvCount: number;
  /** Fetch the PMIDs in the box straight away (they came from the CV). */
  autoFetch?: boolean;
  /** Papers listed on the CV that PubMed could not match. */
  unfound?: { title: string; journal: string; year: string }[];
  onAddUnfound?: (paper: { title: string; journal: string; year: string }) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [nameDraft, setNameDraft] = useState("");
  const [autoFetched, setAutoFetched] = useState(0);
  const pending = parsePmidList(text).filter((pmid) => !existingPmids.includes(pmid) && !cards.some((card) => card.pmid === pmid));
  const latestCards = useRef(cards);
  latestCards.current = cards;

  const fetchAll = async (auto = false) => {
    if (pending.length === 0) {
      if (!auto) setMessage("Paste at least one new PMID (the number on the paper's PubMed page, e.g. 33087458).");
      return;
    }

    setBusy(true);
    setMessage(null);

    try {
      const found = await api.lookupPubmedBatch(pending, petitionerName, hints);
      onCardsChange([...latestCards.current, ...found.map(toCard)]);
      onTextChange("");

      if (auto) setAutoFetched(found.filter((item) => item.status === "found").length);
    } catch (err) {
      setMessage(
        err instanceof ApiError && err.code === "pubmed_unavailable"
          ? "PubMed could not be reached. Try again in a minute, or add the papers by hand below."
          : "Something went wrong looking these up. Please try again.",
      );
    } finally {
      setBusy(false);
    }
  };

  // PMIDs from the CV are fetched straight away: the cards are already here.
  const autoStarted = useRef(false);
  useEffect(() => {
    if (!autoFetch || autoStarted.current || busy || pending.length === 0) return;

    autoStarted.current = true;
    void fetchAll(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoFetch, pending.length]);

  // When the name changes, find the petitioner again on cards they did not pick by hand.
  const lastName = useRef(petitionerName);
  useEffect(() => {
    if (lastName.current === petitionerName) return;

    lastName.current = petitionerName;
    const unpicked = latestCards.current.filter((card) => card.status === "found" && !card.pickedByUser).map((card) => card.pmid);

    if (!petitionerName.trim() || unpicked.length === 0) return;

    void api
      .lookupPubmedBatch(unpicked, petitionerName, hints)
      .then((found) => {
        const fresh = new Map(found.map((item) => [item.pmid, toCard(item)]));

        onCardsChange(
          latestCards.current.map((card) => {
            const next = fresh.get(card.pmid);

            if (!next || card.pickedByUser) return card;

            return {
              ...card,
              confidence: next.confidence,
              candidates: next.candidates,
              values: {
                ...card.values,
                author_position: next.values.author_position,
                author_role: card.roleEditedByUser ? card.values.author_role : next.values.author_role,
              },
              autofilled: [...new Set([...card.autofilled.filter((field) => field !== "author_position" && field !== "author_role"), ...next.autofilled.filter((field) => field === "author_position" || field === "author_role")])],
            };
          }),
        );
      })
      .catch(() => undefined);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [petitionerName]);

  const patchCard = (pmid: string, patch: (card: PmidCard) => PmidCard) =>
    onCardsChange(cards.map((card) => (card.pmid === pmid ? patch(card) : card)));
  const remove = (pmid: string) => onCardsChange(cards.filter((card) => card.pmid !== pmid));

  const found = cards.filter((card) => card.status === "found");
  const needInput = found.filter((card) => cardBlanks(card).length > 0).length;

  return (
    <div className="space-y-4">
      <div className="card space-y-3 p-5 sm:p-6">
        <div className="flex items-center gap-2">
          <h2 className="font-serif text-2xl text-ink">Your papers’ PMIDs</h2>
          <InfoTip text="The PMID is the number on a paper's PubMed page (pubmed.ncbi.nlm.nih.gov/33087458 → 33087458). Elpis fills the year, journal, title, your authorship, co-authors and funding from it, and attaches the PDF when the paper is open access." />
        </div>

        {!petitionerName.trim() ? (
          <div className="rounded-[10px] bg-amber-50 p-3 ring-1 ring-amber-200">
            <label className="text-[13px] font-medium text-amber-900" htmlFor="petitioner-name">
              Your name as it appears on your papers
            </label>
            <p className="text-xs text-amber-900/80">Elpis uses it to find you in each paper’s author list.</p>
            <div className="mt-2 flex gap-2">
              <input id="petitioner-name" className="input max-w-sm" value={nameDraft} onChange={(e) => setNameDraft(e.target.value)} placeholder="e.g. Maya Okafor" />
              <button type="button" className="btn-secondary px-3" disabled={nameDraft.trim().split(/\s+/).length < 2} onClick={() => onPetitionerNameChange(nameDraft.trim())}>
                Save name
              </button>
            </div>
          </div>
        ) : null}

        {autoFetched > 0 ? (
          <p className="rounded-[10px] bg-sky-50 px-3 py-2 text-[13px] text-sky-900 ring-1 ring-sky-100">
            Found {autoFetched} paper{autoFetched === 1 ? "" : "s"} from your CV and fetched {autoFetched === 1 ? "it" : "them"} from PubMed. Check each one below; add any that are missing here.
          </p>
        ) : busy && autoFetch ? (
          <p className="rounded-[10px] bg-sky-50 px-3 py-2 text-[13px] text-sky-900 ring-1 ring-sky-100">
            Fetching the {pending.length} paper{pending.length === 1 ? "" : "s"} found in your CV from PubMed…
          </p>
        ) : fromCvCount > 0 ? (
          <p className="rounded-[10px] bg-sky-50 px-3 py-2 text-[13px] text-sky-900 ring-1 ring-sky-100">
            {fromCvCount} PMID{fromCvCount === 1 ? "" : "s"} found in your CV. Check the list, remove any that are not yours, add any that are missing, then fetch.
          </p>
        ) : null}

        {unfound.length > 0 ? (
          <div className="rounded-[10px] bg-amber-50 px-3 py-2 text-[13px] text-amber-900 ring-1 ring-amber-200">
            <p className="font-medium">
              {unfound.length} paper{unfound.length === 1 ? "" : "s"} on your CV could not be matched on PubMed. Add the PMID above if it has one, or add it without a PMID:
            </p>
            <ul className="mt-1 space-y-1">
              {unfound.map((paper) => (
                <li key={`${paper.year}-${paper.title}`} className="flex flex-wrap items-baseline justify-between gap-2">
                  <span className="min-w-0 flex-1">
                    {paper.title}
                    {paper.journal || paper.year ? <span className="text-amber-900/70"> · {[paper.journal, paper.year].filter(Boolean).join(", ")}</span> : null}
                  </span>
                  {onAddUnfound ? (
                    <button type="button" className="text-xs font-semibold text-brand-700 underline" onClick={() => onAddUnfound(paper)}>
                      Add without a PMID
                    </button>
                  ) : null}
                </li>
              ))}
            </ul>
          </div>
        ) : null}

        <p className="text-sm text-ink-soft">
          One PMID per line, or separated by commas. You can also paste PubMed links.
        </p>
        <textarea
          className="input min-h-[96px] font-mono text-sm"
          placeholder={"33087458\n32051327"}
          value={text}
          onChange={(event) => onTextChange(event.target.value)}
          aria-label="PMIDs"
        />
        <div className="flex flex-wrap items-center gap-3">
          <button type="button" className="btn-primary px-5" onClick={() => void fetchAll(false)} disabled={busy || pending.length === 0}>
            {busy ? "Looking up PubMed…" : pending.length > 1 ? `Fetch ${pending.length} papers from PubMed` : "Fetch from PubMed"}
          </button>
          {message ? <p className="text-sm text-amber-800">{message}</p> : null}
        </div>
      </div>

      {cards.length > 0 ? (
        <div className="rounded-2xl border border-brand-200 bg-brand-50/50 p-4 text-sm text-ink">
          <p className="font-semibold">Check every paper below before you continue.</p>
          <p className="mt-1 text-ink-soft">
            Elpis filled these from PubMed (marked <span className="badge bg-sky-50 text-sky-800">PubMed</span>). Make sure each is your paper and the
            details are right. Amber cells could not be filled automatically: fill them in.
          </p>
        </div>
      ) : null}

      {cards.map((card, index) => (
        <PmidCardView
          key={card.pmid}
          petitionId={petitionId}
          number={index + 1}
          card={card}
          petitionerName={petitionerName}
          onPatch={(patch) => patchCard(card.pmid, patch)}
          onRemove={() => remove(card.pmid)}
        />
      ))}

      {found.length > 0 ? (
        <p className="text-xs text-ink-faint">
          {found.length} paper{found.length === 1 ? "" : "s"} ready to check{needInput > 0 ? ` · ${needInput} still ${needInput === 1 ? "needs" : "need"} input` : ""}
        </p>
      ) : null}
    </div>
  );
}

function PmidCardView({
  petitionId,
  number,
  card,
  petitionerName,
  onPatch,
  onRemove,
}: {
  petitionId: string;
  number: number;
  card: PmidCard;
  petitionerName: string;
  onPatch: (patch: (card: PmidCard) => PmidCard) => void;
  onRemove: () => void;
}) {
  const [picking, setPicking] = useState(false);

  if (card.status !== "found") {
    return (
      <div className="card flex items-start justify-between gap-3 border-red-200 p-4 text-sm">
        <div>
          <p className="font-semibold text-ink">PMID {card.pmid}</p>
          <p className="text-red-700">
            {card.status === "invalid"
              ? "This is not a valid PMID. A PMID is only digits, e.g. 33087458."
              : "PubMed has no paper with this PMID. Check the number, or add the paper by hand below."}
          </p>
        </div>
        <button type="button" className="text-xs font-semibold text-ink-faint hover:text-red-600" onClick={onRemove}>
          Remove
        </button>
      </div>
    );
  }

  const blanks = cardBlanks(card);
  const count = Number(card.values.author_count) || card.authors.length;
  const chip = (field: string) =>
    card.autofilled.includes(field) && !(field === "author_position" && card.pickedByUser) ? (
      <span className="badge ml-2 bg-sky-50 text-sky-800">PubMed</span>
    ) : null;
  const cell = (field: keyof PmidCard["values"]) => `input ${blanks.includes(field) ? "border-amber-300 bg-amber-50" : ""}`;
  const update = (patch: Partial<PmidCard["values"]>) => onPatch((current) => ({ ...current, values: { ...current.values, ...patch } }));

  const choosePosition = (position: string) =>
    onPatch((current) => ({
      ...current,
      pickedByUser: true,
      values: {
        ...current.values,
        author_position: position,
        author_role: current.roleEditedByUser ? current.values.author_role : position ? roleFor(position, current.authors, count) : "",
      },
    }));

  const me = card.authors.find((author) => String(author.position) === card.values.author_position);
  // Not sure: the closest name is filled in and the dropdown stays open.
  const unsure = Boolean(me) && card.confidence !== "high" && !card.pickedByUser;
  const showPicker = picking || !me || unsure;
  // Likely authors first in the picker.
  const ordered = [
    ...card.candidates.map((position) => card.authors.find((author) => author.position === position)).filter((author): author is LookupAuthor => Boolean(author)),
    ...card.authors.filter((author) => !card.candidates.includes(author.position)),
  ];



  return (
    <div className={`card space-y-4 p-5 ${blanks.length > 0 ? "ring-1 ring-amber-200" : ""}`}>
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-[13px] font-medium text-ink-faint">Paper {number} · PMID {card.pmid}</p>
          {blanks.length > 0 ? (
            <p className="mt-1 text-xs font-medium text-amber-800">
              {blanks.length} {blanks.length === 1 ? "thing" : "things"} to fill in
            </p>
          ) : (
            <p className="mt-1 text-xs font-medium text-emerald-700">Everything filled — read it through</p>
          )}
        </div>
        <button type="button" className="text-xs font-semibold text-ink-faint hover:text-red-600" onClick={onRemove}>
          Remove
        </button>
      </div>

      <div>
        <label className="label">Article title {chip("title")}</label>
        <textarea className={`${cell("title")} min-h-[64px]`} value={card.values.title} onChange={(e) => update({ title: e.target.value })} />
      </div>
      <div className="grid gap-4 sm:grid-cols-[1fr_10rem]">
        <div>
          <label className="label">Journal {chip("journal")}</label>
          <input className={cell("journal")} value={card.values.journal} onChange={(e) => update({ journal: e.target.value })} />
        </div>
        <div>
          <label className="label">Year {chip("year")}</label>
          {card.years.length > 1 ? (
            <select className={cell("year")} value={card.values.year} onChange={(e) => update({ year: e.target.value })}>
              <option value="">Choose…</option>
              {card.years.map((year) => (
                <option key={year} value={year}>
                  {year}
                </option>
              ))}
            </select>
          ) : (
            <input className={cell("year")} inputMode="numeric" maxLength={4} value={card.values.year} onChange={(e) => update({ year: e.target.value })} />
          )}
          {card.years.length > 1 ? (
            <p className="mt-1 text-xs text-ink-faint">PubMed lists {card.years.join(" and ")} (online and print).{" "}
              {card.values.year ? "Elpis chose the print year; change it if you cite the other one." : "Pick the year you cite."}</p>
          ) : null}
        </div>
      </div>

      <div>
        <p className="label">
          You in the author list {chip("author_position")}
          <InfoTip text="Elpis finds you among the authors by name (and your institutions when two authors share a name). It uses this to say whether you are first, co-first, last … author, and so your own institution is not counted as a collaborator." />
        </p>
        {me && !picking ? (
          <div className={`flex flex-wrap items-center gap-x-3 gap-y-1 rounded-[10px] px-3 py-2.5 text-sm ${unsure ? "bg-amber-50 ring-1 ring-amber-200" : "bg-paper"}`}>
            <span className="text-ink">
              {unsure ? <span className="font-medium text-amber-900">Best match: </span> : null}
              <span className="font-medium">{me.name}</span>
              <span className="text-ink-soft"> · author {me.position} of {count} </span>
              {card.values.author_role ? (
                <span className="badge bg-brand-50 text-brand-700">{authorRoleLabel(card.values.author_role, me.position, count)}</span>
              ) : null}
            </span>
            {unsure ? (
              <span className="text-xs text-amber-900">
                Your name on this paper is not an exact match for “{petitionerName}”. Check it, or choose yourself below.
              </span>
            ) : (
              <button type="button" className="text-xs text-ink-faint underline underline-offset-2 hover:text-ink" onClick={() => setPicking(true)}>
                Not you? Change
              </button>
            )}
          </div>
        ) : null}
        {showPicker ? (
          <>
            <select
              className={cell("author_position")}
              value={card.values.author_position}
              onChange={(e) => {
                choosePosition(e.target.value);

                if (e.target.value) setPicking(false);
              }}
            >
              <option value="">{card.authors.length > 0 ? "Choose your name…" : "PubMed lists no authors"}</option>
              {ordered.map((author, index) => (
                <option key={author.position} value={String(author.position)}>
                  {author.position}. {author.name}
                  {index === 0 && card.candidates.includes(author.position) ? "  (closest match)" : card.candidates.includes(author.position) ? "  (possible)" : ""}
                </option>
              ))}
            </select>
            {!card.values.author_position ? (
              <p className="mt-1 text-xs text-amber-800">
                {!petitionerName.trim()
                  ? "Add your name above so Elpis can find you, or choose it here."
                  : card.candidates.length > 1
                    ? `${card.candidates.length} authors match “${petitionerName}” equally well. Choose your name.`
                    : `No author on this paper is close to “${petitionerName}”. Choose your name.`}
              </p>
            ) : null}
          </>
        ) : null}
      </div>

      <div className="grid gap-4 sm:grid-cols-[14rem_1fr] sm:items-end">
        <div>
          <label className="label">
            Authorship {card.values.author_role && !card.roleEditedByUser ? <span className="badge ml-2 bg-sky-50 text-sky-800">PubMed</span> : null}
          </label>
          <select
            className="input"
            value={card.values.author_role}
            onChange={(e) => onPatch((current) => ({ ...current, roleEditedByUser: true, values: { ...current.values, author_role: e.target.value } }))}
          >
            <option value="">—</option>
            {AUTHOR_ROLE_OPTIONS.map((option) => (
              <option key={option.value} value={option.value}>
                {option.value === "co_author" && me && me.position > 2 && me.position < count ? authorRoleLabel("co_author", me.position, count) : option.label}
              </option>
            ))}
          </select>
        </div>
        <p className="text-xs text-ink-faint">
          {card.authors.some((author) => author.equalContrib)
            ? "PubMed marks equal contribution on this paper; co-first and co-last authors are read from that."
            : "Change this if the journal lists your role differently (for example, equal contribution)."}
        </p>
      </div>

      <div>
        <p className="label">
          Published article (PDF) <span className="font-normal text-ink-faint">(recommended)</span>
        </p>
        {!card.upload && card.pmcid ? (
          <p className="mb-1.5 text-sm text-emerald-800">
            ✓ In PubMed Central ({card.pmcid}). When you save, Elpis attaches the PDF if its licence allows a download; if not, you can add it later.
          </p>
        ) : !card.upload ? (
          <p className="mb-1.5 text-xs text-amber-800">Not open access: add the published PDF now or later (upload it, or choose it from your Evidence library). It becomes the exhibit for this paper.</p>
        ) : null}
        <EvidenceField
          petitionId={petitionId}
          value={card.upload?.evidenceId ?? ""}
          onChange={(id) => {
            if (!id) onPatch((current) => ({ ...current, upload: null }));
          }}
          label={`Published article: ${(card.values.title || `PMID ${card.pmid}`).slice(0, 80)}`}
          hint="The published PDF of this paper. It is added to your Evidence library as an exhibit."
          expectedKind="publication"
          tags={["authorship", "authorship:publications"]}
          evidence={card.upload ? [{ id: card.upload.evidenceId, title: card.upload.fileName } as EvidenceItem] : []}
          onChosenItem={(item, reading) => onPatch((current) => ({ ...current, upload: { evidenceId: item.id, fileName: item.title, check: reading?.check ?? null } }))}
          required={!card.pmcid}
        />
      </div>
    </div>
  );
}
