import "server-only";
import { createHash } from "node:crypto";
import { getInputs, listRows, setInputs, upsertRow } from "@/lib/db/repository";
import { serverEnv } from "@/lib/env";
import { findLogo } from "./logo-lookup";
import { logoSlots, type LogoSlot } from "./logos";

type Db = Parameters<typeof upsertRow>[0];

export interface LogoFillResult {
  key: string;
  name: string;
  status: "filled" | "kept" | "not_found" | "unavailable" | "skipped";
  source?: string;
}

/** Remembers names Wikipedia had no logo for, so automatic runs don't ask again. */
const LOOKUPS_KEY = "logo_lookups";

/**
 * Fill every empty logo slot from Wikipedia/Wikidata (exact-name matches
 * only). Logos the user uploaded are never replaced. With `onlyNew`, names
 * already looked up without success are skipped (used after each pipeline
 * run, so a missing logo is not looked up again and again).
 */
export async function fillLogos(db: Db, petitionId: string, options: { onlyNew?: boolean } = {}): Promise<LogoFillResult[]> {
  const [rows, inputs] = await Promise.all([listRows(db, petitionId), getInputs(db, petitionId)]);
  const tried = { ...(inputs[LOOKUPS_KEY] ?? {}) };
  const results: LogoFillResult[] = [];
  const looked = new Map<string, Awaited<ReturnType<typeof findLogo>> | "unavailable">();

  for (const slot of logoSlots(rows, inputs)) {
    if (slot.current) {
      results.push({ key: slot.key, name: slot.name, status: "kept" });
      continue;
    }

    const cacheKey = slot.name.toLowerCase();

    if (options.onlyNew && tried[cacheKey] === "not_found") {
      results.push({ key: slot.key, name: slot.name, status: "skipped" });
      continue;
    }

    if (!looked.has(cacheKey)) {
      looked.set(cacheKey, await findLogo(slot.name).catch(() => "unavailable" as const));
    }

    const found = looked.get(cacheKey)!;

    if (found === "unavailable") {
      results.push({ key: slot.key, name: slot.name, status: "unavailable" });
      continue;
    }

    if (!found) {
      tried[cacheKey] = "not_found";
      results.push({ key: slot.key, name: slot.name, status: "not_found" });
      continue;
    }

    const checksum = createHash("sha256").update(found.bytes).digest("hex");
    const storagePath = `${petitionId}/figures/${checksum}.${found.mime === "image/png" ? "png" : "jpg"}`;
    const { error } = await db.storage
      .from(serverEnv.evidenceBucket)
      .upload(storagePath, found.bytes, { contentType: found.mime, upsert: true });

    if (error) {
      results.push({ key: slot.key, name: slot.name, status: "unavailable" });
      continue;
    }

    await saveLogo(db, petitionId, slot, storagePath, rows, inputs);
    tried[cacheKey] = "filled";
    results.push({ key: slot.key, name: slot.name, status: "filled", source: found.sourcePage });
  }

  await setInputs(db, petitionId, LOOKUPS_KEY, tried);

  return results;
}

async function saveLogo(
  db: Parameters<typeof upsertRow>[0],
  petitionId: string,
  slot: LogoSlot,
  storagePath: string,
  rows: Awaited<ReturnType<typeof listRows>>,
  inputs: Record<string, Record<string, string>>,
): Promise<void> {
  if (slot.target.type === "input") {
    const values = { ...(inputs[slot.target.criterionKey] ?? {}), [slot.target.field]: storagePath };
    inputs[slot.target.criterionKey] = values;
    await setInputs(db, petitionId, slot.target.criterionKey, values);
    return;
  }

  const target = slot.target;
  const row = rows.find((entry) => entry.id === target.rowId);

  if (!row) {
    return;
  }

  row.values = { ...row.values, [target.field]: storagePath };
  await upsertRow(db, {
    rowId: row.id,
    petitionId,
    criterionKey: row.criterionKey,
    tableKey: row.tableKey,
    rowIndex: row.rowIndex,
    values: row.values,
    evidenceItemIds: row.evidenceItemIds,
  });
}
