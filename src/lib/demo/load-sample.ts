import "server-only";
import { createHash } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { PDFDocument, StandardFonts, rgb } from "pdf-lib";
import { Resvg } from "@resvg/resvg-js";
import { createPetition, insertEvidence, setInputs, upsertRow } from "@/lib/db/repository";
import { serverEnv } from "@/lib/env";
import { FULL_PETITION, NAME } from "./sample-petition";

/**
 * Create a petition from the fictional full-size sample, so a user can see
 * what a complete, 30+ page letter looks like and how each section reads.
 * Every exhibit is a generated one-page PDF that says it is sample data, and
 * every logo a generated placeholder; nothing here is a real person's.
 */
export async function loadSamplePetition(db: SupabaseClient, userId: string): Promise<string> {
  const petition = await createPetition(db, userId, `Sample — ${NAME.replace(/, Ph\.D\.$/, "")} (fictional)`, "en");
  const petitionId = petition.id;
  const idMap = new Map<string, string>();
  const pathMap = new Map<string, string>();

  // Exhibits: one generated PDF each, in the sample's (scrambled) upload order.
  for (const item of FULL_PETITION.evidence) {
    const bytes = await samplePdf(item.title);
    const checksum = createHash("sha256").update(bytes).digest("hex");
    const storagePath = `${petitionId}/${checksum}.pdf`;
    const { error } = await db.storage
      .from(serverEnv.evidenceBucket)
      .upload(storagePath, bytes, { contentType: "application/pdf", upsert: true });

    if (error) {
      throw error;
    }

    const saved = await insertEvidence(db, {
      petitionId,
      title: item.title,
      orderIndex: item.orderIndex,
      source: "user_upload",
      storagePath,
      byteSize: bytes.byteLength,
      checksum,
      criterionKeys: item.criterionKeys,
      verificationStatus: "verified",
      scanClean: true,
    });
    idMap.set(item.id, saved.id);
  }

  // Logos and figure screenshots: generated placeholder images.
  const imagePaths = new Set<string>();
  const visit = (value: string) => {
    if (/^pet\/figures\//.test(value)) {
      imagePaths.add(value);
    }
  };
  FULL_PETITION.rows.forEach((row) => Object.values(row.values).forEach(visit));
  Object.values(FULL_PETITION.inputs).forEach((values) => Object.values(values).forEach(visit));

  for (const [index, path] of [...imagePaths].entries()) {
    const png = placeholderImage(index);
    const storagePath = `${petitionId}/figures/${createHash("sha256").update(png).digest("hex")}.png`;
    await db.storage.from(serverEnv.evidenceBucket).upload(storagePath, png, { contentType: "image/png", upsert: true });
    pathMap.set(path, storagePath);
  }

  const remap = (value: string) => idMap.get(value) ?? pathMap.get(value) ?? value;
  const remapValues = (values: Record<string, string>) =>
    Object.fromEntries(Object.entries(values).map(([key, value]) => [key, remap(value)]));

  // Rows reference each other (e.g. pub_row_id): insert in order, mapping ids.
  for (const row of FULL_PETITION.rows) {
    const saved = await upsertRow(db, {
      petitionId,
      criterionKey: row.criterionKey,
      tableKey: row.tableKey,
      rowIndex: row.rowIndex,
      values: remapValues(row.values),
      evidenceItemIds: row.evidenceItemIds.map(remap),
    });
    idMap.set(row.id, saved.id);
  }

  // Second pass: references to rows that were inserted later.
  const { listRows } = await import("@/lib/db/repository");

  for (const row of await listRows(db, petitionId)) {
    const values = remapValues(row.values);

    if (Object.entries(values).some(([key, value]) => row.values[key] !== value)) {
      await upsertRow(db, { ...row, rowId: row.id, petitionId, values });
    }
  }

  for (const [key, values] of Object.entries(FULL_PETITION.inputs)) {
    await setInputs(db, petitionId, key, remapValues(values));
  }

  return petitionId;
}

async function samplePdf(title: string): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const page = doc.addPage([612, 792]);
  page.drawText("SAMPLE EXHIBIT — FICTIONAL DATA", { x: 72, y: 720, size: 10, font: bold, color: rgb(0.75, 0.1, 0.1) });
  const words = title.replace(/[^\x20-\x7E]/g, "-").split(" ");
  let line = "";
  let y = 690;

  for (const word of words) {
    if (font.widthOfTextAtSize(`${line} ${word}`, 16) > 468) {
      page.drawText(line, { x: 72, y, size: 16, font: bold });
      y -= 22;
      line = word;
    } else {
      line = line ? `${line} ${word}` : word;
    }
  }

  page.drawText(line, { x: 72, y, size: 16, font: bold });
  page.drawText("This document stands in for a real exhibit in the Elpis sample petition.", { x: 72, y: y - 34, size: 11, font });

  return doc.save();
}

function placeholderImage(index: number): Uint8Array {
  const colors = ["#0E3692", "#00B9F2", "#1F7A5C", "#8A3FFC", "#C00000", "#B45309"];
  const color = colors[index % colors.length];
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="240" height="120"><rect width="240" height="120" rx="14" fill="${color}"/><rect x="18" y="18" width="84" height="84" rx="42" fill="#ffffff" opacity="0.9"/><rect x="118" y="38" width="100" height="14" rx="7" fill="#ffffff" opacity="0.85"/><rect x="118" y="64" width="72" height="14" rx="7" fill="#ffffff" opacity="0.6"/></svg>`;

  return new Resvg(svg).render().asPng();
}
