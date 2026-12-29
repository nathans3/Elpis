import { expect, it } from "vitest";
import { CRITERIA } from "@/lib/criteria/registry";
import { AGENT_TASKS } from "@/lib/agents/catalog";
import { en } from "@/lib/i18n/en";
it("every registry and task string key has English text", () => {
  const keys = new Set<string>();
  const add = (k?: string) => k && keys.add(k);
  for (const c of CRITERIA) {
    add(c.titleKey); add(c.summaryKey);
    for (const f of c.inputs) { add(f.labelKey); add((f as { hintKey?: string }).hintKey); }
    for (const tb of [...c.tables, ...(c.sharedTables ?? []).map((s) => s.table)]) {
      add(tb.captionKey ?? undefined);
      for (const f of tb.fields) { add(f.labelKey); add((f as { hintKey?: string }).hintKey); }
    }
  }
  for (const t of AGENT_TASKS) { add(t.titleKey); add(t.instructionKey); }
  const get = (k: string) => en[k];
  expect([...keys].filter((k) => get(k) === undefined)).toEqual([]);
});
