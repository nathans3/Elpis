import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { demoFrom, readDemoFile, saveDemoFile } from "@/lib/demo/store";
import { DEMO_PETITION_ID, DEMO_USER_ID } from "@/lib/demo/constants";

describe("demo store", () => {
  it("returns the seeded demo petition for the demo user", async () => {
    const { data, error } = await demoFrom("petitions")
      .select("id, owner_id, title, locale, status")
      .eq("owner_id", DEMO_USER_ID)
      .order("created_at", { ascending: false });

    expect(error).toBeNull();
    expect(data?.some((row) => row.id === DEMO_PETITION_ID)).toBe(true);
  });

  it("keeps files on disk, not inside the data file", async () => {
    // Load the store first so the data file exists.
    await demoFrom("petitions").select("id").eq("owner_id", DEMO_USER_ID);

    const dir = process.env.ELPIS_DEMO_DIR!;
    const bytes = new TextEncoder().encode(`%PDF-test-${Date.now()}`);

    saveDemoFile("petition-x/file one.pdf", bytes);

    expect(Buffer.from(readDemoFile("petition-x/file one.pdf")!).toString()).toBe(Buffer.from(bytes).toString());
    expect(existsSync(join(dir, "files", encodeURIComponent("petition-x/file one.pdf")))).toBe(true);
    expect(readFileSync(join(dir, "demo-store.json"), "utf8")).not.toContain(Buffer.from(bytes).toString("base64"));
  });
});
