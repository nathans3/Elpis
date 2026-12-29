import { requirePetitionOwner } from "@/lib/auth";
import { writeAudit } from "@/lib/db/repository";
import { canExportDraft } from "@/lib/documents/assemble";
import { loadAssembledPetition, loadExhibitBundleFiles } from "@/lib/documents/load";
import { renderExhibitBundle } from "@/lib/documents/exhibits";
import { renderDocx } from "@/lib/documents/docx";
import { renderPdf } from "@/lib/documents/pdf";
import { fail, guard, notFound, unauthorized } from "@/lib/api/respond";

/**
 * Assemble and export the petition. Sections are ordered per the reference
 * template, all citations are resolved, and export is blocked if any citation
 * is unresolved. Returns the letter as PDF or DOCX, or (format=exhibits) the
 * exhibit bundle: every exhibit PDF merged, with numbered pages.
 */
export async function POST(
  request: Request,
  { params }: { params: { id: string } },
) {
  return guard(async () => {
    const auth = await requirePetitionOwner(params.id);

    if (!auth) {
      return unauthorized();
    }

    const url = new URL(request.url);
    const requested = url.searchParams.get("format");

    if (requested === "exhibits") {
      const files = await loadExhibitBundleFiles(auth.db, auth.userId, params.id);

      if (!files) {
        return notFound();
      }

      if (files.length === 0) {
        return fail("no_exhibits", 422, "The letter does not cite any exhibits yet.");
      }

      await writeAudit(auth.db, {
        petitionId: params.id,
        actorId: auth.userId,
        action: "petition.exhibits",
        detail: { exhibits: files.length },
      });

      const bundle = await renderExhibitBundle(files, "Petition");

      return new Response(new Uint8Array(bundle), {
        headers: {
          "Content-Type": "application/pdf",
          "Content-Disposition": `attachment; filename="exhibits-${params.id}.pdf"`,
        },
      });
    }

    const format = requested === "docx" ? "docx" : "pdf";
    const assembled = await loadAssembledPetition(auth.db, auth.userId, params.id, { exhibitFiles: true });

    if (!assembled) {
      return notFound();
    }

    // Open items (placeholders, missing PDFs) stay visible in the draft; only
    // an empty letter cannot be exported.
    if (!canExportDraft(assembled)) {
      return fail("cannot_export", 422, "No sections have content yet.");
    }

    await writeAudit(auth.db, {
      petitionId: params.id,
      actorId: auth.userId,
      action: "petition.assemble",
      detail: { format, sections: assembled.sections.length },
    });

    if (format === "docx") {
      const buffer = await renderDocx(assembled);

      return new Response(new Uint8Array(buffer), {
        headers: {
          "Content-Type":
            "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
          "Content-Disposition": `attachment; filename="petition-${params.id}.docx"`,
        },
      });
    }

    const buffer = await renderPdf(assembled);

    return new Response(new Uint8Array(buffer), {
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `attachment; filename="petition-${params.id}.pdf"`,
      },
    });
  });
}
