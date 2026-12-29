import { describe, expect, it } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { evaluateCompletion } from "@/lib/criteria/completion";
import { deletePetition } from "@/lib/db/repository";
import { GET as demoLogin } from "@/app/api/auth/demo/route";
import { row } from "../helpers/factories";

describe("requirements panel", () => {
  it("does not count empty optional tables as completed", () => {
    const result = evaluateCompletion({
      criterionKey: "authorship",
      inputs: {},
      rowsByTable: { publications: [row({ criterionKey: "authorship", tableKey: "publications", values: { year: "2020", journal: "J", title: "T" } })] },
    });
    const publications = result.requirements.find((req) => req.id === "table:publications")!;
    const presentations = result.requirements.find((req) => req.id === "table:presentations")!;

    expect(publications.satisfied).toBe(true);
    expect(publications.optionalEmpty).toBeUndefined();
    // Nothing entered: not missing, but listed apart from completed items.
    expect(presentations.satisfied).toBe(true);
    expect(presentations.optionalEmpty).toBe(true);
  });
});

describe("demo sign-in", () => {
  const location = async (next?: string) => {
    const url = `http://localhost:3000/api/auth/demo${next !== undefined ? `?next=${encodeURIComponent(next)}` : ""}`;

    return new URL((await demoLogin(new Request(url))).headers.get("location")!).toString();
  };

  it("starts on the dashboard", async () => {
    expect(await location()).toBe("http://localhost:3000/dashboard");
  });

  it("follows same-site paths only", async () => {
    expect(await location("/petitions/p1")).toBe("http://localhost:3000/petitions/p1");
    expect(await location("//evil.example/x")).toBe("http://localhost:3000/dashboard");
    expect(await location("/\\evil.example")).toBe("http://localhost:3000/dashboard");
    expect(await location("https://evil.example")).toBe("http://localhost:3000/dashboard");
  });
});

describe("deleting a petition", () => {
  it("removes its rows, records and stored files, and only its own", async () => {
    const deletes: string[] = [];
    let removed: string[] = [];
    const db = {
      from: (table: string) => ({
        select: () => ({
          eq: async () =>
            table === "evidence_items"
              ? { data: [{ storage_path: "pet1/a.pdf" }, { storage_path: null }, { storage_path: "other/x.pdf" }] }
              : { data: [{ values: { image: "pet1/figures/abc.png", title: "x" } }] },
        }),
        delete: () => ({
          eq: async (column: string, value: string) => {
            deletes.push(`${table}.${column}=${value}`);

            return { error: null };
          },
        }),
      }),
      storage: { from: () => ({ remove: async (paths: string[]) => ((removed = paths), { data: [], error: null }) }) },
    } as unknown as SupabaseClient;

    await deletePetition(db, "pet1", "evidence");

    expect(deletes).toEqual([
      "evidence_rows.petition_id=pet1",
      "criterion_inputs.petition_id=pet1",
      "section_drafts.petition_id=pet1",
      "evidence_items.petition_id=pet1",
      "audit_logs.petition_id=pet1",
      "petitions.id=pet1",
    ]);
    expect(removed).toEqual(["pet1/a.pdf", "pet1/figures/abc.png"]);
  });
});

describe("section cards", () => {
  it("count “[needs input]” left in the text as open items", async () => {
    const { sectionCards } = await import("@/lib/records/status");
    const cards = sectionCards(
      [
        {
          criterionKey: "continued_work",
          status: "ready",
          blocks: [{ kind: "paragraph", runs: [{ text: "I work at [needs input] as a [needs input]." }] }],
          warnings: [],
          generatorVersion: "test",
        },
      ],
      {},
      new Set(),
    );
    const card = cards.find((entry) => entry.key === "continued_work")!;

    expect(card.status).toBe("needs_input");
    expect(card.openItems).toBe(2);
  });
});
