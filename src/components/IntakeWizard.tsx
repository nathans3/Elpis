"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { AnimatePresence, motion } from "framer-motion";
import { softSpring, spring } from "@/components/motion";
import { StepGuide, type GuideContent } from "@/components/StepGuide";
import { useI18n } from "@/lib/i18n/context";
import { api, ApiError } from "@/lib/api/client";
import type { EvidenceItem, EvidenceRow } from "@/lib/types";
import { ProfileStep } from "@/components/ProfileStep";
import { isPmid, normalizePmid } from "@/lib/validation/schemas";
import { PmidIntake, parsePmidList, type PmidCard } from "@/components/intake/PmidIntake";
import { BuildsLine } from "@/components/intake/BuildsLine";
import { TableReview } from "@/components/intake/TableReview";
import { DocCheckNote } from "@/components/DocCheckNote";
import type { DocCheck, DocKind } from "@/lib/documents/kinds";
import type { DocFields, DocReading } from "@/lib/documents/read";
import { EvidenceCell } from "@/components/workspace/EvidenceCell";
import { EvidenceField } from "@/components/evidence/EvidenceField";
import { AUTHOR_ROLE_OPTIONS } from "@/lib/pipeline/author-role";
import { INTAKE_KEY, writeIntakeState, type IntakeState, type IntakeStep } from "@/lib/records/intake-state";

interface ColConfig {
  fieldKey: string;
  labelKey: string;
  type: "year" | "text" | "textarea" | "pmid" | "select";
  required: boolean;
  hint?: string;
  options?: { value: string; label: string }[];
}

/** A PDF uploaded with each entry of a step. */
interface PdfSlot {
  key: string;
  /** The table field that stores this PDF's evidence id (when the table has one). */
  field?: string;
  label: string;
  hint: string;
  required: boolean;
  kind: DocKind;
}

interface StepConfig {
  key: string;
  headingKey: string;
  captionKey: string;
  stepLabelKey: string;
  criterionKey: string;
  tableKey: string;
  evidenceCriterionKeys: string[];
  guide: GuideContent;
  cols: ColConfig[];
  pdfs: PdfSlot[];
}

// Order: Publications → Presentations → Manuscript reviews
const STEPS: StepConfig[] = [
  {
    key: "publications",
    guide: {
      title: "Your published research",
      why: "Publications support the 'authorship of scholarly articles' criterion, one of the most important parts of an EB-1A petition. Each row becomes an entry in your publications table and a numbered exhibit.",
      need: [
        "The PMID (PubMed ID) of each paper: the number at the end of its PubMed link",
        "Required: the PDF of each published article (Elpis attaches open-access ones itself)",
        "For papers not on PubMed: the year, journal and title",
      ],
      steps: [
        "Paste all your PMIDs and press 'Fetch from PubMed'. Elpis fills in each paper's year, journal, title and your place in the author list.",
        "Read every paper card. Fill in the amber cells Elpis could not fill (for example, which year to cite or your name among the authors).",
        "Use '+ Add a paper that has no PMID' for anything not on PubMed.",
        "Press 'Save and review', read the finished table, fix anything with Edit, then press 'These look right'.",
      ],
      tip: "Include only peer-reviewed original research here. Posters and talks go in the next step.",
    },
    headingKey: "intake.publications.heading",
    captionKey: "intake.publications.caption",
    stepLabelKey: "intake.stepPublications",
    criterionKey: "authorship",
    tableKey: "publications",
    evidenceCriterionKeys: ["authorship"],
    cols: [
      {
        fieldKey: "pmid",
        labelKey: "fields.pmid",
        type: "pmid",
        required: false,
        hint: "Optional. Enter it first: Elpis fills in the year, journal and title from PubMed, and later looks up co-authors and funding.",
      },
      { fieldKey: "year", labelKey: "fields.year", type: "year", required: true },
      { fieldKey: "journal", labelKey: "fields.journal", type: "text", required: true },
      { fieldKey: "title", labelKey: "fields.article_title", type: "textarea", required: true },
    ],
    pdfs: [{ key: "main", label: "Published article", hint: "The published article as a PDF. Elpis checks it is the right kind of document.", required: true, kind: "publication" }],
  },
  {
    key: "presentations",
    guide: {
      title: "Conference presentations",
      why: "Posters and talks at scientific congresses show your work is recognized by the field. They support your authorship criterion alongside your publications.",
      need: [
        "The year, conference name and venue for each presentation",
        "The title of your abstract or poster",
        "Required: the abstract, programme page, acceptance email or award certificate as a PDF",
      ],
      steps: [
        "Add the evidence PDF first: Elpis reads the meeting, year, venue, title and any award from it.",
        "Check the year, conference, venue and title of the poster or talk.",
        "Click 'Add another entry' for each additional presentation.",
        "Press 'Save and review' to add them to your table and move to manuscript reviews.",
      ],
      tip: "USCIS treats presentations as supporting evidence, not proof on their own, so list your publications first.",
    },
    headingKey: "intake.presentations.heading",
    captionKey: "intake.presentations.caption",
    stepLabelKey: "intake.stepPresentations",
    criterionKey: "authorship",
    tableKey: "presentations",
    evidenceCriterionKeys: ["authorship"],
    cols: [
      { fieldKey: "year", labelKey: "fields.year", type: "year", required: true },
      { fieldKey: "conference", labelKey: "fields.conference", type: "text", required: true },
      {
        fieldKey: "venue",
        labelKey: "fields.venue",
        type: "text",
        required: false,
        hint: "City and country (or online) where the conference was held.",
      },
      { fieldKey: "abstract_title", labelKey: "fields.abstract_title", type: "textarea", required: true },
      {
        fieldKey: "presentation_type",
        labelKey: "fields.presentation_type",
        type: "select",
        required: false,
        options: [
          { value: "poster", label: "Poster" },
          { value: "talk", label: "Talk" },
        ],
        hint: "The letter says “I presented a poster…” or “…a talk…”.",
      },
    ],
    pdfs: [
      {
        key: "presentation_pdf",
        field: "presentation_pdf",
        label: "Presentation evidence",
        hint: "The published abstract, the programme page or acceptance email showing your name, or an award certificate. Elpis reads the meeting, title and any award from it.",
        required: true,
        kind: "presentation",
      },
    ],
  },
  {
    key: "reviews",
    guide: {
      title: "Manuscripts you reviewed",
      why: "Peer reviewing for journals satisfies the 'judging the work of others' criterion. Each review you list becomes a row in your manuscript review table.",
      need: [
        "The year and journal for each review you completed",
        "The manuscript title (or ID if the title is confidential)",
        "Required: the journal's email confirming you completed the review (e.g. 'thank you for reviewing'), saved as a PDF",
        "Optional: the journal's email inviting you to review, saved as a PDF",
      ],
      steps: [
        "Upload the completion email for each review. Elpis reads the journal, year and manuscript title from it.",
        "Upload the invitation email too if you have it.",
        "Check the year, journal and manuscript title, and add an entry for every review, including repeat reviews for the same journal.",
        "Press 'Save and review' to read the finished table, then build your petition.",
      ],
      tip: "Reviews you completed on your own count most. Note any reviews you did for top-ranked journals.",
    },
    headingKey: "intake.reviews.heading",
    captionKey: "intake.reviews.caption",
    stepLabelKey: "intake.stepReviews",
    criterionKey: "judging",
    tableKey: "manuscript_reviews",
    evidenceCriterionKeys: ["judging"],
    cols: [
      { fieldKey: "year", labelKey: "fields.year", type: "year", required: true },
      { fieldKey: "journal", labelKey: "fields.journal", type: "text", required: true },
      {
        fieldKey: "manuscript_title",
        labelKey: "fields.manuscript_title",
        type: "textarea",
        required: false,
      },
    ],
    pdfs: [
      {
        key: "completion_pdf",
        field: "completion_pdf",
        label: "Review completed",
        hint: "The journal's email confirming you completed the review (e.g. 'thank you for reviewing'), saved as a PDF.",
        required: true,
        kind: "review_confirmation",
      },
      {
        key: "invitation_pdf",
        field: "invitation_pdf",
        label: "Invitation to review",
        hint: "The journal's email inviting you to review this manuscript, saved as a PDF (optional).",
        required: false,
        kind: "review_invitation",
      },
    ],
  },
];

interface DraftUpload {
  evidenceId: string;
  fileName: string;
  size: number;
  check: DocCheck | null;
}

interface DraftRow {
  draftId: string;
  values: Record<string, string>;
  /** The PDFs by slot, uploaded (and read) as soon as each is chosen. */
  uploads: Record<string, DraftUpload>;
  /** The slot being uploaded right now. */
  uploading?: string | null;
  uploadError?: string;
  /** Suggested from the CV (shown with a chip until saved). */
  fromCv?: boolean;
  /** Fields filled from an uploaded document (shown with a chip). */
  fromDocument?: string[];
}

function newDraft(draftId: string, values: Record<string, string> = {}, fromCv = false): DraftRow {
  return { draftId, values, uploads: {}, fromCv };
}

const TABLE_STEPS: IntakeStep[] = ["publications", "presentations", "manuscript_reviews"];

/** Steps shown before the three tables (step 1: About you & documents). */
const LEADING_STEPS = 1;

export function IntakeWizard({
  petitionId,
  initialRows,
  initialRecord,
  initialEvidence,
  initialIntake,
}: {
  petitionId: string;
  initialRows: EvidenceRow[];
  initialRecord: Record<string, string>;
  initialEvidence: EvidenceItem[];
  /** Where the user was when they left (step, typed PMIDs, what the CV gave). */
  initialIntake: IntakeState;
}) {
  const { t } = useI18n();
  const router = useRouter();

  const [savedRows, setSavedRows] = useState<Record<string, EvidenceRow[]>>(() => {
    const grouped: Record<string, EvidenceRow[]> = {};

    for (const step of STEPS) {
      grouped[step.tableKey] = initialRows
        .filter((r) => r.tableKey === step.tableKey)
        .sort((a, b) => a.rowIndex - b.rowIndex);
    }

    return grouped;
  });

  const resumeIndex = TABLE_STEPS.indexOf(initialIntake.step);
  const [step, setStep] = useState(Math.max(0, resumeIndex));
  const [profileStage, setProfileStage] = useState(initialIntake.step === "profile");
  const [intake, setIntake] = useState<IntakeState>(initialIntake);
  const [record, setRecord] = useState(initialRecord);
  const totalSteps = STEPS.length + LEADING_STEPS;
  const position = profileStage ? 1 : step + 1 + LEADING_STEPS;
  const [guideOpen, setGuideOpen] = useState(false);

  // Each step starts at the top of the page (steps differ in length).
  useEffect(() => {
    window.scrollTo({ top: 0, behavior: "smooth" });
  }, [step, profileStage]);
  const closeGuide = useCallback(() => setGuideOpen(false), []);
  const nextDraftId = useRef(1);
  const makeDraft = () => newDraft(`draft-${nextDraftId.current++}`);
  const [drafts, setDrafts] = useState<DraftRow[]>(() => [newDraft("draft-0")]);
  // The PMID box; starts with what was typed before, or the CV's PMIDs.
  const savedPmids = (savedRows.publications ?? []).map((row) => row.values.pmid ?? "").filter(Boolean);
  const [pmidText, setPmidText] = useState(() => {
    if (initialIntake.pendingPmids.trim()) return initialIntake.pendingPmids;
    if (initialIntake.cvUsed.includes("publications")) return "";

    return initialIntake.cvPmids.filter((pmid) => !savedPmids.includes(pmid)).join("\n");
  });
  const cvPmidsInBox = parsePmidList(pmidText).filter((pmid) => intake.cvPmids.includes(pmid)).length;
  const [saving, setSaving] = useState(false);
  const [savingNote, setSavingNote] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  // Publications start from PMIDs; papers without one are added by hand.
  const [pmidCards, setPmidCards] = useState<PmidCard[]>([]);
  const [manualOpen, setManualOpen] = useState(false);
  // After saving a table, the user reads it through and confirms it.
  const [reviewing, setReviewing] = useState(
    initialIntake.stage === "review" && resumeIndex >= 0 && initialRows.some((row) => row.tableKey === TABLE_STEPS[resumeIndex]),
  );
  const [confirming, setConfirming] = useState(false);

  const currentStep = STEPS[step]!;
  const currentSaved = savedRows[currentStep.tableKey] ?? [];

  // Remember where the user is, so leaving and coming back opens this step.
  const firstSave = useRef(true);
  useEffect(() => {
    if (firstSave.current) {
      firstSave.current = false;
      return;
    }

    const next: IntakeState = {
      ...intake,
      step: profileStage ? "profile" : (TABLE_STEPS[step] ?? "publications"),
      stage: reviewing ? "review" : "entry",
      // Papers fetched but not saved yet come back in the PMID box.
      pendingPmids: [pmidText.trim(), ...pmidCards.map((card) => card.pmid).filter((pmid) => !parsePmidList(pmidText).includes(pmid))]
        .filter(Boolean)
        .join("\n"),
    };
    const timer = setTimeout(() => {
      void api.saveInputs(petitionId, INTAKE_KEY, writeIntakeState(next)).catch(() => undefined);
    }, 500);

    return () => clearTimeout(timer);
  }, [petitionId, intake, profileStage, step, reviewing, pmidText, pmidCards]);

  // Presentations and reviews found in the CV arrive as entries to check.
  useEffect(() => {
    if (profileStage || reviewing) return;

    const key = currentStep.tableKey;

    if (intake.cvUsed.includes(key) || (savedRows[key] ?? []).length > 0) return;

    const suggestions: Record<string, string>[] =
      key === "presentations"
        ? intake.cvPresentations.map((entry) => ({ ...entry, award: entry.award ?? "" }))
        : key === "manuscript_reviews"
          ? intake.cvReviews.map((entry) => ({ year: entry.year, journal: entry.journal, manuscript_title: entry.manuscript_title ?? "" }))
          : [];

    if (suggestions.length === 0) return;

    setDrafts(suggestions.map((values) => newDraft(`draft-${nextDraftId.current++}`, values, true)));
    setIntake((current) => ({ ...current, cvUsed: [...current.cvUsed, key] }));
  }, [profileStage, reviewing, currentStep.tableKey, intake.cvUsed, intake.cvPresentations, intake.cvReviews, savedRows]);

  const resetDrafts = () => setDrafts([makeDraft()]);

  const addDraftRow = () => setDrafts((prev) => [...prev, makeDraft()]);

  const removeDraftRow = (draftId: string) =>
    setDrafts((prev) => {
      const next = prev.filter((d) => d.draftId !== draftId);
      return next.length === 0 ? [makeDraft()] : next;
    });

  // PubMed lookup per entry: fills empty year/journal/title from an exact PMID.
  const [lookups, setLookups] = useState<Record<string, { state: "loading" | "done" | "error"; note: string }>>({});
  const lookupPmid = async (draftId: string, raw: string) => {
    const pmid = normalizePmid(raw.trim());

    if (!isPmid(pmid)) {
      return;
    }

    setLookups((prev) => ({ ...prev, [draftId]: { state: "loading", note: "Looking up PubMed…" } }));

    try {
      const found = await api.lookupPubmed(pmid);
      const filled: string[] = [];
      setDrafts((prev) =>
        prev.map((d) => {
          if (d.draftId !== draftId) {
            return d;
          }

          const values = { ...d.values };
          const fill = (key: string, value: string, label: string) => {
            if (value && !(values[key] ?? "").trim()) {
              values[key] = value;
              filled.push(label);
            }
          };
          fill("year", found.year, "year");
          fill("journal", found.journal, "journal");
          fill("title", found.title, "title");

          return { ...d, values };
        }),
      );
      const yearNote =
        !found.year && found.years.length > 1 ? ` PubMed lists ${found.years.join(" and ")} (online and print); enter the year you cite.` : "";
      setLookups((prev) => ({
        ...prev,
        [draftId]: {
          state: "done",
          // (React may run the state updater twice in development; list each field once.)
          note: `${filled.length > 0 ? `Filled ${[...new Set(filled)].join(", ")} from PubMed — please check.` : "Found on PubMed; your entries were kept."}${yearNote}`,
        },
      }));
    } catch (err) {
      const code = err instanceof ApiError ? err.code : "";
      setLookups((prev) => ({
        ...prev,
        [draftId]: { state: "error", note: code === "not_found" ? "This PMID was not found on PubMed. Check the number." : "PubMed could not be reached; enter the details by hand." },
      }));
    }
  };

  const updateDraftValue = (draftId: string, field: string, value: string) =>
    setDrafts((prev) =>
      prev.map((d) =>
        d.draftId === draftId ? { ...d, values: { ...d.values, [field]: value } } : d,
      ),
    );

  const patchDraft = (draftId: string, patch: Partial<DraftRow>) =>
    setDrafts((prev) => prev.map((d) => (d.draftId === draftId ? { ...d, ...patch } : d)));

  /**
   * A row's PDF was added (uploaded new, read and checked, or picked from the
   * library). What Elpis read from a new upload fills empty cells.
   */
  const attachDraftEvidence = (draftId: string, slot: PdfSlot, item: EvidenceItem, reading: DocReading | null) => {
    const review = reading?.fields.review;
    const presentation = reading?.fields.presentation;

    setDrafts((prev) =>
      prev.map((d) => {
        if (d.draftId !== draftId) return d;

        const values = { ...d.values };
        const filled: string[] = [];
        const fill = (field: string, value: string) => {
          if (value.trim() && !(values[field] ?? "").trim() && currentStep.cols.some((col) => col.fieldKey === field)) {
            values[field] = value.trim();
            filled.push(field);
          }
        };

        // A review email names the journal, the year and often the manuscript.
        if (review) {
          fill("journal", review.journal);
          fill("year", /^(19|20)\d{2}$/.test(review.year.trim()) ? review.year.trim() : "");
          fill("manuscript_title", review.manuscript_title);
        }

        // A presentation's abstract or programme page names the meeting.
        if (presentation) {
          fill("conference", presentation.conference);
          fill("year", /^(19|20)\d{2}$/.test(presentation.year.trim()) ? presentation.year.trim() : "");
          fill("venue", presentation.venue);
          fill("abstract_title", presentation.abstract_title);
          fill("presentation_type", presentation.presentation_type);
          // Read from the evidence, never typed: whether the abstract was
          // published, and any award with its exact wording (checked again
          // against the PDF when the row is saved).
          if (!values.abstract_published && presentation.abstract_published) values.abstract_published = presentation.abstract_published;
          if (!values.award && presentation.award.trim()) {
            values.award = presentation.award.trim();
            values.award_quote = presentation.award_quote.trim();
            values.award_emphasis = presentation.award_emphasis.filter((word) => presentation.award_quote.toLowerCase().includes(word.toLowerCase())).join(" | ");
          }
        }

        return {
          ...d,
          values,
          fromDocument: [...new Set([...(d.fromDocument ?? []), ...filled])],
          uploadError: undefined,
          uploads: { ...d.uploads, [slot.key]: { evidenceId: item.id, fileName: item.title, size: item.byteSize ?? 0, check: reading?.check ?? null } },
        };
      }),
    );
  };

  const removeDraftUpload = (draftId: string, slotKey: string) =>
    setDrafts((prev) =>
      prev.map((d) => {
        if (d.draftId !== draftId) return d;

        const uploads = { ...d.uploads };
        delete uploads[slotKey];

        return { ...d, uploads };
      }),
    );

  const removeSavedRow = async (rowId: string) => {
    setSaving(true);

    try {
      await api.deleteRow(petitionId, rowId);
      setSavedRows((prev) => ({
        ...prev,
        [currentStep.tableKey]: (prev[currentStep.tableKey] ?? []).filter(
          (r) => r.id !== rowId,
        ),
      }));
    } catch {
      // silently ignore
    } finally {
      setSaving(false);
    }
  };

  const isDraftFilled = (d: DraftRow) =>
    currentStep.cols.some((col) => d.values[col.fieldKey]?.trim()) || Object.keys(d.uploads).length > 0;

  const advance = async (targetStep: number | "finish") => {
    if (targetStep === "finish") {
      // Recommendation letters and other documents can be added later from the
      // petition; the build never waits for them.
      // Setup is done: from now on the petition opens on its overview.
      const done: IntakeState = { ...intake, step: "manuscript_reviews", stage: "entry", pendingPmids: "", completedAt: new Date().toISOString() };
      firstSave.current = true;
      await api.saveInputs(petitionId, INTAKE_KEY, writeIntakeState(done)).catch(() => undefined);
      resetDrafts();
      setPmidCards([]);
      setManualOpen(false);
      setReviewing(false);
      // Build the derived tables now; the overview then runs every research
      // step the uploads make possible (and resumes them on each visit), and
      // shows what each upload is building.
      void api.startPipeline(petitionId).catch(() => undefined);
      router.push(`/petitions/${petitionId}`);
    } else {
      resetDrafts();
      setPmidCards([]);
      setManualOpen(false);
      setReviewing(false);
      setStep(targetStep);
      setError(null);
    }
  };

  /** Save what was entered; then read the table through ("review") or move on ("skip"). */
  const saveAndAdvance = async (targetStep: number | "finish", mode: "review" | "skip" = "review") => {
    setError(null);
    const filledDrafts = drafts.filter(isDraftFilled);
    const isPublications = currentStep.tableKey === "publications";

    // PMIDs PubMed could not find are left out (they stay in the box when reviewing).
    if (isPublications && mode === "review" && pmidCards.some((card) => card.status !== "found")) {
      setError("Remove the PMIDs PubMed could not find (or correct them) before continuing, or press Skip to leave them out.");
      return;
    }

    if (drafts.some((d) => d.uploading)) {
      setError("Wait for the PDF to finish uploading.");
      return;
    }

    // Elpis attaches open-access PDFs (in PubMed Central) on save.
    // PDFs Elpis cannot attach (not open access) can be added later, from the
    // table or the Evidence library; they never block moving on.

    const foundCards = pmidCards.filter((card) => card.status === "found");

    if (isPublications && foundCards.length > 0) {
      setSaving(true);

      try {
        const newRows: EvidenceRow[] = [];

        for (const card of foundCards) {
          const autofilled = card.autofilled.filter(
            (field) => !(field === "author_position" && card.pickedByUser) && !(field === "author_role" && card.roleEditedByUser),
          );

          newRows.push(
            await api.upsertRow(petitionId, {
              criterionKey: currentStep.criterionKey,
              tableKey: "publications",
              values: {
                pmid: card.pmid,
                ...card.values,
                issn: card.issns.join(","),
                autofilled: autofilled.join(","),
                source: "pubmed",
              },
              evidenceItemIds: card.upload ? [card.upload.evidenceId] : [],
            }),
          );
        }

        // Attach open-access PDFs now, before the user reads the table.
        setSavingNote("Attaching open-access PDFs from PubMed Central…");
        const withoutPdf = newRows.filter((row) => row.evidenceItemIds.length === 0).map((row) => row.id);

        if (withoutPdf.length > 0) {
          const attached = await api.attachFullText(petitionId, withoutPdf).catch(() => [] as EvidenceRow[]);
          const byId = new Map(attached.map((row) => [row.id, row]));

          for (let index = 0; index < newRows.length; index += 1) {
            newRows[index] = byId.get(newRows[index]!.id) ?? newRows[index]!;
          }
        }

        setSavingNote(null);
        setSavedRows((prev) => ({ ...prev, publications: [...(prev.publications ?? []), ...newRows] }));
        setPmidCards([]);
        // Co-authors, funding, metrics and rankings start filling right away.
        void api.startPipeline(petitionId).catch(() => undefined);
      } catch (err) {
        setError(err instanceof ApiError ? err.code : "Failed to save. Please try again.");
        setSaving(false);
        setSavingNote(null);
        return;
      }

      setSaving(false);
    }

    // Entries that cannot be saved yet: when skipping they are left out, otherwise the user is told.
    const problem = (d: DraftRow): string | null => {
      for (const col of currentStep.cols) {
        if (col.required && !d.values[col.fieldKey]?.trim()) return `"${t(col.labelKey)}" is required on every filled row`;
      }

      const yr = d.values["year"]?.trim();
      if (yr && !/^(19|20)\d{2}$/.test(yr)) return "Year must be 4 digits (e.g. 2023)";

      const pmid = d.values["pmid"]?.trim();
      if (pmid && !isPmid(normalizePmid(pmid))) return "PMID must be the number PubMed shows for the article (e.g. 33087458)";

      return null;
    };

    if (mode === "review") {
      const first = filledDrafts.map(problem).find(Boolean);

      if (first) {
        setError(`${first}. Fix it, or press Skip to continue without the incomplete entries.`);
        return;
      }
    }

    const savable = filledDrafts.filter((d) => !problem(d));

    if (savable.length > 0) {
      setSaving(true);

      try {
        const newRows: EvidenceRow[] = [];

        for (const d of savable) {
          // Required PDFs first (they are the exhibit cited first).
          const slots = [...currentStep.pdfs].sort((a, b) => Number(b.required) - Number(a.required));
          const evidenceItemIds = slots.map((slot) => d.uploads[slot.key]?.evidenceId).filter((id): id is string => Boolean(id));
          const pdfValues = Object.fromEntries(
            currentStep.pdfs.filter((slot) => slot.field).map((slot) => [slot.field!, d.uploads[slot.key]?.evidenceId ?? ""]),
          );

          const row = await api.upsertRow(petitionId, {
            criterionKey: currentStep.criterionKey,
            tableKey: currentStep.tableKey,
            values: { ...d.values, ...pdfValues, autofilled: [...(d.fromDocument ?? [])].join(",") },
            evidenceItemIds,
          });

          newRows.push(row);
        }

        setSavedRows((prev) => ({
          ...prev,
          [currentStep.tableKey]: [
            ...(prev[currentStep.tableKey] ?? []),
            ...newRows,
          ],
        }));
      } catch (err) {
        setError(err instanceof ApiError ? err.code : "Failed to save. Please try again.");
        setSaving(false);
        return;
      } finally {
        setSaving(false);
      }
    }

    resetDrafts();
    setManualOpen(false);

    // Something is in this table: read it through and confirm it first.
    const hasRows = currentSaved.length + foundCards.length + savable.length > 0;

    if (mode === "review" && hasRows) {
      setReviewing(true);
      return;
    }

    await advance(targetStep);
  };

  const confirmTable = async (targetStep: number | "finish") => {
    setConfirming(true);
    setError(null);

    try {
      await api.confirmTable(petitionId, currentStep.tableKey, currentSaved);
      await advance(targetStep);
    } catch {
      setError("Could not save your confirmation. Please try again.");
    } finally {
      setConfirming(false);
    }
  };

  const goToStep = (idx: number) => {
    resetDrafts();
    setPmidCards([]);
    setManualOpen(false);
    setReviewing(false);
    setStep(idx);
    setError(null);
  };

  const isLast = step === STEPS.length - 1;


  return (
    <div className="space-y-8">
      <StepGuide
        open={guideOpen}
        onClose={closeGuide}
        stepNumber={position}
        totalSteps={totalSteps}
        guide={currentStep.guide}
        isLast={isLast}
      />

      {/* Step header */}
      <div>
        <div className="flex items-center justify-between">
          <p className="eyebrow">
            {t("intake.step")} {position} {t("intake.of")} {totalSteps}
          </p>
          <p className="text-[13px] text-ink-faint">
            {Math.round((position / totalSteps) * 100)}%
          </p>
        </div>

        <div className="mt-3 h-1 overflow-hidden rounded-full bg-stone-200/70">
          <motion.div
            className="h-full rounded-full bg-brand-600"
            animate={{ width: `${(position / totalSteps) * 100}%` }}
            transition={softSpring}
          />
        </div>

        <div className="mt-5 inline-flex flex-wrap gap-1 rounded-[8px] border border-[color:var(--hairline)] bg-paper-raised p-1">
          <button
            type="button"
            onClick={() => {
              resetDrafts();
              setError(null);
              setProfileStage(true);
            }}
            className={[
              "relative rounded-[6px] px-3.5 py-1.5 font-mono text-[12px] uppercase tracking-[0.06em] transition-colors",
              profileStage ? "text-white" : "text-ink-soft",
            ].join(" ")}
          >
            {profileStage ? (
              <motion.span layoutId="intake-step-pill" transition={spring} className="absolute inset-0 rounded-[6px] bg-ink" />
            ) : null}
            <span className="relative">{profileStage ? "1. " : "✓ "}{t("intake.stepProfile")}</span>
          </button>
          {STEPS.map((s, i) => (
            <button
              key={s.key}
              type="button"
              onClick={() => {
                setProfileStage(false);
                goToStep(i);
              }}
              className={[
                "relative rounded-[6px] px-3.5 py-1.5 font-mono text-[12px] uppercase tracking-[0.06em] transition-colors",
                !profileStage && i === step
                  ? "text-white"
                  : !profileStage && i < step
                    ? "text-ink-soft"
                    : "text-ink-faint hover:text-ink",
              ].join(" ")}
            >
              {!profileStage && i === step ? (
                <motion.span
                  layoutId="intake-step-pill"
                  transition={spring}
                  className="absolute inset-0 rounded-[6px] bg-ink"
                />
              ) : null}
              <span className="relative">
                {!profileStage && i < step ? "✓ " : `${i + 1 + LEADING_STEPS}. `}
                {t(s.stepLabelKey)}
              </span>
            </button>
          ))}
        </div>

        {profileStage ? (
          <div>
            <h1 className="mt-6 max-w-3xl font-serif text-4xl leading-[1.08] tracking-tight text-ink sm:text-[44px]">
              {t("intake.profile.heading")}
            </h1>
            <p className="mt-3 max-w-2xl text-sm leading-relaxed text-ink-soft">{t("intake.profile.caption")}</p>
          </div>
        ) : null}
        <AnimatePresence mode="wait" initial={false}>
          {profileStage ? null : (
          <motion.div
            key={currentStep.key}
            initial={{ opacity: 0, x: 16 }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0, x: -16 }}
            transition={{ duration: 0.2 }}
          >
            <h1 className="mt-6 max-w-3xl font-serif text-4xl leading-[1.08] tracking-tight text-ink sm:text-[44px]">
              {t(currentStep.headingKey)}
            </h1>
            <p className="mt-3 max-w-2xl text-sm leading-relaxed text-ink-soft">
              {t(currentStep.captionKey)}
            </p>
            <BuildsLine
              className="mt-4 max-w-3xl"
              source={currentStep.tableKey === "publications" ? "pmids" : currentStep.tableKey === "presentations" ? "presentations" : "reviews"}
            />
            <button
              type="button"
              onClick={() => setGuideOpen(true)}
              className="mt-4 inline-flex items-center gap-2 rounded-full border border-stone-200 bg-white px-3.5 py-1.5 text-xs font-semibold text-brand-700 shadow-sm transition hover:-translate-y-px hover:border-brand-300"
            >
              <span className="flex h-4 w-4 items-center justify-center rounded-full bg-brand-600 text-[10px] font-bold text-white">?</span>
              How this step works
            </button>
          </motion.div>
          )}
        </AnimatePresence>
      </div>

      {profileStage ? (
        <ProfileStep
          petitionId={petitionId}
          initial={record}
          initialEvidence={initialEvidence}
          initialRows={initialRows.filter((row) => row.tableKey === "recommendation_letters" || row.tableKey === "prior_petitions")}
          onDone={() => {
            setProfileStage(false);
            setStep(0);
            setError(null);
            router.refresh();
          }}
          onSaved={setRecord}
          onCvRead={(fields: DocFields) => {
            setIntake((current) => ({
              ...current,
              cvPmids: [...new Set([...current.cvPmids, ...fields.pmids])],
              cvPresentations: fields.presentations.length > 0 ? fields.presentations : current.cvPresentations,
              cvReviews: fields.reviews.length > 0 ? fields.reviews : current.cvReviews,
              cvUnfound: fields.unfoundPublications.map((paper) => ({ title: paper.title, journal: paper.journal, year: paper.year })),
              cvInstitutions: [...new Set([...current.cvInstitutions, ...fields.institutions])],
              // A new CV is offered again on every step that has nothing saved yet.
              cvUsed: [],
            }));
            const fresh = fields.pmids.filter((pmid) => !savedPmids.includes(pmid) && !parsePmidList(pmidText).includes(pmid));

            if (fresh.length > 0) {
              setPmidText((current) => [current.trim(), ...fresh].filter(Boolean).join("\n"));
            }
          }}
        />
      ) : (
      <>
      {reviewing ? (
        <>
          <TableReview
            petitionId={petitionId}
            title={t(currentStep.stepLabelKey)}
            rows={currentSaved}
            columns={[
              ...currentStep.cols.map((col) => ({
                fieldKey: col.fieldKey,
                label: t(col.labelKey),
                required: col.required,
                options: col.options,
              })),
              ...(currentStep.tableKey === "publications"
                ? [{ fieldKey: "author_role", label: "Authorship", options: AUTHOR_ROLE_OPTIONS }]
                : []),
            ]}
            onRowsChange={(rows) => setSavedRows((prev) => ({ ...prev, [currentStep.tableKey]: rows }))}
            pdfColumns={currentStep.pdfs.map((slot) => ({
              field: slot.field,
              label: currentStep.pdfs.length > 1 ? slot.label : "PDF",
              kind: slot.kind,
              required: slot.required,
            }))}
            evidenceTags={currentStep.evidenceCriterionKeys}
            autoLabel={currentStep.tableKey === "publications" ? "PubMed" : "Read from the document"}
            onAddMore={() => setReviewing(false)}
            onConfirm={() => void confirmTable(isLast ? "finish" : step + 1)}
            confirming={confirming}
            confirmLabel={isLast ? "These look right — build my petition →" : "These look right — continue →"}
          />
          {error ? <p className="text-sm text-red-600">{error}</p> : null}
            </>
      ) : (
      <>
      {/* Entries already saved for this step, shown as the table they become */}
      {currentSaved.length > 0 ? (
        <div className="card overflow-hidden p-0">
          <div className="flex items-center justify-between border-b border-[color:var(--hairline)] px-5 py-3">
            <p className="text-[13px] font-medium text-ink-faint">
              Added to your petition table
            </p>
            <span className="badge bg-brand-50 text-brand-700">
              {currentSaved.length} {currentSaved.length === 1 ? t("intake.entry") : t("intake.entries")}
            </span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-sm">
              <thead>
                <tr className="border-b border-stone-200/70">
                  <th className="w-10 px-4 py-2.5 text-left text-xs font-semibold text-ink-faint">No</th>
                  {currentStep.cols.map((col) => (
                    <th key={col.fieldKey} className="px-4 py-2.5 text-left text-xs font-semibold text-ink-faint">
                      {t(col.labelKey)}
                    </th>
                  ))}
                  <th className="w-40 px-4 py-2.5 text-left text-xs font-semibold text-ink-faint">PDF</th>
                  <th className="w-10 px-2 py-2.5" />
                </tr>
              </thead>
              <tbody>
                {currentSaved.map((row, idx) => (
                  <tr key={row.id} className="border-b border-stone-100 last:border-0">
                    <td className="px-4 py-3 text-ink-faint">{idx + 1}</td>
                    {currentStep.cols.map((col) => (
                      <td key={col.fieldKey} className="px-4 py-3 text-ink">
                        {row.values[col.fieldKey] ?? "—"}
                      </td>
                    ))}
                    <td className="px-4 py-3">
                      <EvidenceCell
                        petitionId={petitionId}
                        row={row}
                        expectedKind={currentStep.pdfs[0]?.kind ?? null}
                        evidenceTags={currentStep.evidenceCriterionKeys}
                        onRowChange={(next) =>
                          setSavedRows((prev) => ({
                            ...prev,
                            [currentStep.tableKey]: (prev[currentStep.tableKey] ?? []).map((item) => (item.id === next.id ? next : item)),
                          }))
                        }
                      />
                    </td>
                    <td className="px-2 py-3 text-right">
                      <button
                        type="button"
                        onClick={() => removeSavedRow(row.id)}
                        disabled={saving}
                        className="rounded-full p-1 text-ink-faint transition hover:bg-red-50 hover:text-red-600 disabled:opacity-30"
                        aria-label="Remove entry"
                      >
                        <svg className="h-4 w-4" viewBox="0 0 20 20" fill="currentColor">
                          <path fillRule="evenodd" d="M4.293 4.293a1 1 0 011.414 0L10 8.586l4.293-4.293a1 1 0 111.414 1.414L11.414 10l4.293 4.293a1 1 0 01-1.414 1.414L10 11.414l-4.293 4.293a1 1 0 01-1.414-1.414L8.586 10 4.293 5.707a1 1 0 010-1.414z" clipRule="evenodd" />
                        </svg>
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ) : null}

      {currentStep.tableKey === "publications" ? (
        <PmidIntake
          petitionId={petitionId}
          cards={pmidCards}
          onCardsChange={setPmidCards}
          text={pmidText}
          onTextChange={setPmidText}
          petitionerName={record.full_name ?? ""}
          onPetitionerNameChange={(name) => {
            const next = { ...record, full_name: name };
            setRecord(next);
            void api.saveInputs(petitionId, "records", next).catch(() => undefined);
          }}
          hints={[record.employer ?? "", record.degree_university ?? "", ...intake.cvInstitutions].filter(Boolean)}
          existingPmids={currentSaved.map((row) => row.values.pmid ?? "").filter(Boolean)}
          fromCvCount={cvPmidsInBox}
          autoFetch={cvPmidsInBox > 0}
          unfound={intake.cvUnfound.filter(
            (paper) => !currentSaved.some((row) => (row.values.title ?? "").trim().toLowerCase() === paper.title.trim().toLowerCase()),
          )}
          onAddUnfound={(paper) => {
            setManualOpen(true);
            // Replace any empty entry with the paper, keep filled ones.
            setDrafts((prev) => [
              ...prev.filter((d) => isDraftFilled(d)),
              newDraft(`draft-${nextDraftId.current++}`, { year: paper.year, journal: paper.journal, title: paper.title }, true),
            ]);
            setIntake((current) => ({ ...current, cvUnfound: current.cvUnfound.filter((entry) => entry.title !== paper.title) }));
          }}
        />
      ) : null}

      {currentStep.tableKey === "publications" && !manualOpen ? (
        <button
          type="button"
          onClick={() => setManualOpen(true)}
          className="text-sm font-semibold text-brand-700 hover:underline"
        >
          + Add a paper that has no PMID
        </button>
      ) : (
      /* Entry forms */
      <div className="space-y-4">
        <AnimatePresence initial={false}>
          {drafts.map((draft, idx) => (
            <motion.div
              key={draft.draftId}
              layout
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.98 }}
              transition={softSpring}
              className="card p-5 sm:p-6"
            >
              <div className="mb-5 flex items-center justify-between">
                <h2 className="flex items-center gap-2 font-serif text-2xl text-ink">
                  Entry {currentSaved.length + idx + 1}
                  {draft.fromCv ? <span className="badge bg-sky-50 font-sans text-sky-800">From your CV</span> : null}
                </h2>
                {drafts.length > 1 || isDraftFilled(draft) ? (
                  <button
                    type="button"
                    onClick={() => removeDraftRow(draft.draftId)}
                    className="text-xs font-semibold text-ink-faint transition hover:text-red-600"
                  >
                    {drafts.length > 1 ? "Remove" : "Clear"}
                  </button>
                ) : null}
              </div>

              <div className="space-y-4">
                {currentStep.cols.map((col) => {
                  const inputId = `${draft.draftId}-${col.fieldKey}`;

                  return (
                    <div key={col.fieldKey}>
                      <label htmlFor={inputId} className="label">
                        {t(col.labelKey)}
                        {col.required ? <span className="ml-0.5 text-red-500">*</span> : null}
                        {draft.fromDocument?.includes(col.fieldKey) ? <span className="badge ml-2 bg-sky-50 text-sky-800">From the document</span> : null}
                      </label>
                      {col.type === "select" ? (
                        <select
                          id={inputId}
                          className="input max-w-[16rem]"
                          value={draft.values[col.fieldKey] ?? ""}
                          onChange={(e) => updateDraftValue(draft.draftId, col.fieldKey, e.target.value)}
                        >
                          <option value="">—</option>
                          {(col.options ?? []).map((option) => (
                            <option key={option.value} value={option.value}>
                              {option.label}
                            </option>
                          ))}
                        </select>
                      ) : col.type === "textarea" ? (
                        <textarea
                          id={inputId}
                          rows={2}
                          className="input min-h-[72px] resize-y"
                          placeholder={`Enter the ${t(col.labelKey).toLowerCase()}`}
                          value={draft.values[col.fieldKey] ?? ""}
                          onChange={(e) => updateDraftValue(draft.draftId, col.fieldKey, e.target.value)}
                        />
                      ) : (
                        <input
                          id={inputId}
                          type="text"
                          inputMode={col.type === "year" || col.type === "pmid" ? "numeric" : undefined}
                          maxLength={col.type === "year" ? 4 : col.type === "pmid" ? 16 : undefined}
                          className={
                            col.type === "year" || col.type === "pmid"
                              ? "input max-w-[12rem]"
                              : "input"
                          }
                          placeholder={
                            col.type === "year"
                              ? "e.g. 2023"
                              : col.type === "pmid"
                                ? "e.g. 33087458"
                                : `Enter the ${t(col.labelKey).toLowerCase()}`
                          }
                          value={draft.values[col.fieldKey] ?? ""}
                          onChange={(e) => updateDraftValue(draft.draftId, col.fieldKey, e.target.value)}
                          onBlur={col.type === "pmid" ? (e) => void lookupPmid(draft.draftId, e.target.value) : undefined}
                        />
                      )}
                      {col.type === "pmid" && lookups[draft.draftId] ? (
                        <p
                          className={`mt-1 text-xs ${lookups[draft.draftId]!.state === "error" ? "text-amber-700" : "text-brand-700"}`}
                          role="status"
                        >
                          {lookups[draft.draftId]!.note}
                        </p>
                      ) : null}
                      {col.hint ? (
                        <p className="mt-1 text-xs text-ink-faint">{col.hint}</p>
                      ) : null}
                    </div>
                  );
                })}

                {currentStep.pdfs.map((slot) => (
                  <div key={slot.key}>
                    <p className="label">
                      {slot.label} (PDF){" "}
                      <span className="font-normal text-ink-faint">{slot.required ? "(recommended)" : "(optional)"}</span>
                    </p>
                    <p className="mb-1.5 text-xs text-ink-faint">{slot.hint}</p>
                    <EvidenceField
                      petitionId={petitionId}
                      value={draft.uploads[slot.key]?.evidenceId ?? ""}
                      onChange={(id) => {
                        if (!id) removeDraftUpload(draft.draftId, slot.key);
                      }}
                      label={`${slot.label} (PDF)`}
                      hint={slot.hint}
                      expectedKind={slot.kind}
                      tags={[...currentStep.evidenceCriterionKeys, `${currentStep.criterionKey}:${currentStep.tableKey}`]}
                      evidence={draft.uploads[slot.key] ? [{ id: draft.uploads[slot.key]!.evidenceId, title: draft.uploads[slot.key]!.fileName } as EvidenceItem] : []}
                      onChosenItem={(item, reading) => attachDraftEvidence(draft.draftId, slot, item, reading)}
                      required={slot.required}
                    />
                  </div>
                ))}
                {draft.uploadError ? <p className="mt-1 text-xs text-red-600">{draft.uploadError}</p> : null}
              </div>
            </motion.div>
          ))}
        </AnimatePresence>

        <button
          type="button"
          onClick={addDraftRow}
          className="flex w-full items-center justify-center gap-2 rounded-[20px] border border-dashed border-[color:var(--hairline-strong)] py-4 text-[15px] font-medium text-brand-700 transition hover:border-brand-500"
        >
          <svg className="h-4 w-4" viewBox="0 0 20 20" fill="currentColor">
            <path fillRule="evenodd" d="M10 5a1 1 0 011 1v3h3a1 1 0 110 2h-3v3a1 1 0 11-2 0v-3H6a1 1 0 110-2h3V6a1 1 0 011-1z" clipRule="evenodd" />
          </svg>
          Add another entry
        </button>
      </div>
      )}

      {error ? <p className="text-sm text-red-600">{error}</p> : null}

      {/* Navigation */}
      <div className="flex items-center justify-between border-t border-stone-200 pt-5">
        <button
          type="button"
          className="btn-ghost"
          onClick={() => {
            if (step === 0) {
              resetDrafts();
              setError(null);
              setProfileStage(true);
            } else {
              goToStep(step - 1);
            }
          }}
          disabled={saving}
        >
          ← {t("common.back")}
        </button>

        <div className="flex items-center gap-3">
          <button
            type="button"
            className="btn-ghost text-ink-faint"
            onClick={() => saveAndAdvance(isLast ? "finish" : step + 1, "skip")}
            disabled={saving}
          >
            {isLast ? "Skip and build my petition" : "Skip"}
          </button>
          <button
            type="button"
            className="btn-primary px-5"
            onClick={() => saveAndAdvance(isLast ? "finish" : step + 1)}
            disabled={saving}
          >
            {saving ? savingNote ?? t("common.loading") : "Save and review →"}
          </button>
        </div>
      </div>
      </>
      )}
      </>
      )}
    </div>
  );
}

/** "820 KB", "2.4 MB" (never "0.00 MB" for small files). */
function formatBytes(bytes: number): string {
  if (bytes < 1024 * 1024) {
    return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  }

  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}
