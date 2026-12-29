import { z } from "zod";
import { requirePetitionOwner } from "@/lib/auth";
import { getInputs, getProfile, listRows, setInputs, writeAudit } from "@/lib/db/repository";
import { badRequest, fail, guard, notFound, ok, unauthorized } from "@/lib/api/respond";
import { groupRowsByTable } from "@/lib/drafting/context";
import { resolveApplicantRecord, toApplicantProfile } from "@/lib/records/profile";
import {
  ARGUMENT_PREFIX,
  acceptedArgument,
  argumentSlots,
  factsHash,
  slotRecord,
  validateArgument,
  type SavedArgument,
} from "@/lib/drafting/argument/slots";
import { ARGUMENT_PROMPT_VERSION, claudeConfigured, draftArgumentWithClaude } from "@/lib/ai/claude";

async function load(params: { id: string }, criterionKey: string) {
  const auth = await requirePetitionOwner(params.id);

  if (!auth) {
    return null;
  }

  const [rows, inputs, profile] = await Promise.all([
    listRows(auth.db, params.id),
    getInputs(auth.db, params.id),
    getProfile(auth.db, auth.userId),
  ]);
  const record = resolveApplicantRecord(inputs, profile);
  const slots = argumentSlots({
    criterionKey,
    rowsByTable: groupRowsByTable(rows),
    inputs: inputs[criterionKey] ?? {},
    record: slotRecord(toApplicantProfile(record)),
  });

  return { auth, inputs, slots };
}

/** The argument slots of a section, with any accepted paragraph. */
export async function GET(request: Request, { params }: { params: { id: string } }) {
  return guard(async () => {
    const criterionKey = new URL(request.url).searchParams.get("criterionKey") ?? "";
    const loaded = await load(params, criterionKey);

    if (!loaded) {
      return unauthorized();
    }

    const inputs = loaded.inputs[criterionKey] ?? {};

    return ok({
      aiAvailable: claudeConfigured(),
      slots: loaded.slots.map((slot) => ({
        id: slot.id,
        taskId: slot.taskId,
        label: slot.label,
        facts: slot.facts.facts,
        accepted: acceptedArgument(inputs, slot),
        stale: Boolean(inputs[`${ARGUMENT_PREFIX}${slot.id}`]) && !acceptedArgument(inputs, slot),
      })),
    });
  });
}

const bodySchema = z.object({
  criterionKey: z.string().min(1),
  slotId: z.string().min(1).max(200),
  action: z.enum(["draft", "save", "remove"]),
  text: z.string().max(2000).optional(),
  origin: z.enum(["ai", "edited"]).optional(),
  model: z.string().max(80).optional(),
});

/**
 * draft: ask Claude for a paragraph from the slot's facts (checked, not saved).
 * save:  keep a paragraph for the letter (checked again; edits are allowed).
 * remove: go back to the template wording.
 */
export async function POST(request: Request, { params }: { params: { id: string } }) {
  return guard(async () => {
    const parsed = bodySchema.safeParse(await request.json().catch(() => null));

    if (!parsed.success) {
      return badRequest("invalid_body");
    }

    const { criterionKey, slotId, action } = parsed.data;
    const loaded = await load(params, criterionKey);

    if (!loaded) {
      return unauthorized();
    }

    const slot = loaded.slots.find((entry) => entry.id === slotId);

    if (!slot) {
      return notFound();
    }

    const values = { ...(loaded.inputs[criterionKey] ?? {}) };
    const key = `${ARGUMENT_PREFIX}${slot.id}`;

    if (action === "draft") {
      if (!claudeConfigured()) {
        return fail("ai_not_configured", 409, "Set AI_PROVIDER=anthropic and an Anthropic API key to draft with Claude.");
      }

      let text = "";
      let model = "";
      let check = { ok: false, problems: [] as string[] };

      // One retry: a draft that breaks a grounding rule is rewritten once.
      for (let attempt = 0; attempt < 2 && !check.ok; attempt += 1) {
        try {
          const drafted = await draftArgumentWithClaude(
            attempt === 0 ? slot.label : `${slot.label}. Your previous draft was rejected: ${check.problems.join(" ")}`,
            slot.facts,
          );
          text = drafted.paragraph;
          model = drafted.model;
          check = validateArgument(text, slot.facts);
        } catch (error) {
          const code = error instanceof Error ? error.message : "claude_failed";

          return fail(code.startsWith("claude_") ? code : "claude_failed", 502, "Claude could not draft this paragraph right now.");
        }
      }

      await writeAudit(loaded.auth.db, {
        petitionId: params.id,
        actorId: loaded.auth.userId,
        action: "argument.draft",
        detail: { slot: slot.id, model, promptVersion: ARGUMENT_PROMPT_VERSION, ok: check.ok },
      });

      return ok({ text, model, check });
    }

    if (action === "remove") {
      delete values[key];
      await setInputs(loaded.auth.db, params.id, criterionKey, values);

      return ok({ removed: true });
    }

    const text = parsed.data.text?.trim() ?? "";
    const check = validateArgument(text, slot.facts);

    if (!check.ok) {
      return fail("argument_invalid", 422, check.problems.join(" "));
    }

    const saved: SavedArgument = {
      text,
      factsHash: factsHash(slot.facts),
      model: parsed.data.model ?? "",
      promptVersion: ARGUMENT_PROMPT_VERSION,
      origin: parsed.data.origin ?? "edited",
      savedAt: new Date().toISOString(),
    };
    values[key] = JSON.stringify(saved);
    await setInputs(loaded.auth.db, params.id, criterionKey, values);

    return ok({ saved });
  });
}
