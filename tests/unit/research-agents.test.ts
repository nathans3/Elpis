import { describe, expect, it, vi } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { createDemoClient } from "@/lib/demo/store";
import { DEMO_PETITION_ID, DEMO_USER_ID } from "@/lib/demo/constants";
import { refersToPaper } from "@/lib/research/news-agent";
import { quoteOnPage } from "@/lib/research/agent";
import { readJobs, runJobBatch } from "@/lib/research/jobs";
import { countryFromIso } from "@/lib/pipeline/author-affiliations";
import { PRIOR_FINDING_CRITERIA, PRIOR_FINDING_KINDS, EDITORIAL_BOARDS_TABLE, PRESENTATIONS_TABLE } from "@/lib/criteria/tables";
import { listNavTasksFor } from "@/lib/agents/catalog";

// Research needs Claude: off in tests unless a test turns it on.
const enabled = vi.hoisted(() => ({ value: false }));
vi.mock("@/lib/research/agent", async (original) => ({
  ...(await original<typeof import("@/lib/research/agent")>()),
  researchEnabled: () => enabled.value,
}));

const db = createDemoClient() as unknown as SupabaseClient;

describe("news articles are only kept when they refer to the paper", () => {
  const pub = { title: "Imaginary receptor signalling drives fictional immune responses", journal: "Journal of Pretend Biology" };

  it("accepts an article that names the paper's title", () => {
    expect(refersToPaper("Scientists report imaginary receptor signalling drives fictional immune responses in mice.", pub, [])).toBeNull();
  });

  it("accepts the journal named together with an author", () => {
    expect(refersToPaper("Published in the Journal of Pretend Biology, the study led by Lindqvist shows…", pub, ["Lindqvist"])).toBeNull();
  });

  it("rejects a page about something else", () => {
    expect(refersToPaper("A new smartphone was released today.", pub, ["Lindqvist"])).not.toBeNull();
    expect(refersToPaper("Journal of Pretend Biology publishes many papers.", pub, ["Lindqvist"])).not.toBeNull();
  });
});

describe("quotations are kept only if they are on the filed page", () => {
  it("matches word for word (allowing … omissions)", () => {
    const page = "About the journal. The Journal of Pretend Biology publishes original research articles that report novel findings. We also publish reviews.";
    expect(quoteOnPage("The Journal of Pretend Biology publishes original research articles that report novel findings.", page)).toBe(true);
    expect(quoteOnPage("The Journal of Pretend Biology publishes … novel findings.", page)).toBe(true);
    expect(quoteOnPage("The journal only publishes groundbreaking work.", page)).toBe(false);
    expect(quoteOnPage("", page)).toBe(false);
  });
});

describe("research jobs", () => {
  it("say plainly that they need Claude, and do nothing else", async () => {
    enabled.value = false;
    const runner = vi.fn();
    const status = await runJobBatch(db, DEMO_PETITION_ID, DEMO_USER_ID, "journals", runner);

    expect(status.state).toBe("needs_claude");
    expect(status.message).toMatch(/ANTHROPIC_API_KEY/);
    expect(runner).not.toHaveBeenCalled();
  });

  it("record progress, what was done and what needs the user", async () => {
    enabled.value = true;
    // (The references job always has work; the others need the user's data.)
    const status = await runJobBatch(db, DEMO_PETITION_ID, DEMO_USER_ID, "references", async (ctx) => {
      ctx.setTotal(2);
      await ctx.finish("a", "Journal A: found you on its Editorial Board page.");
      await ctx.finish("b", "Journal B: couldn't confirm you online. Add your appointment email.", true);
    });

    expect(status).toMatchObject({ state: "done", done: 2, total: 2 });
    expect(status.log).toHaveLength(2);
    expect(status.needs).toEqual(["Journal B: couldn't confirm you online. Add your appointment email."]);
    expect((await readJobs(db, DEMO_PETITION_ID)).references?.state).toBe("done");
  });

  it("finish at once, without asking for Claude, when there is nothing to work on", async () => {
    enabled.value = false;
    let ran = false;
    const status = await runJobBatch(db, DEMO_PETITION_ID, DEMO_USER_ID, "boards", async () => {
      ran = true;
    });

    expect(ran).toBe(false);
    expect(status).toMatchObject({ state: "done", message: "Nothing to research yet." });
  });

  it("stop with a reason and keep what was found when an item fails", async () => {
    enabled.value = true;
    const status = await runJobBatch(db, DEMO_PETITION_ID, DEMO_USER_ID, "references", async (ctx) => {
      ctx.setTotal(2);
      await ctx.finish("p1", "Paper 1: found 1 news article.");
      throw new Error("network down");
    });

    expect(status.state).toBe("failed");
    expect(status.message).toMatch(/network down/);
    expect(status.finished).toEqual(["p1"]);
  });
});

describe("what the user types and what Elpis reads", () => {
  it("editorial boards: only the journal is typed", () => {
    expect(EDITORIAL_BOARDS_TABLE.fields.filter((field) => !field.hidden).map((field) => field.id)).toEqual(["journal"]);
  });

  it("presentations: no award or abstract-published fields to type; evidence required", () => {
    const visible = PRESENTATIONS_TABLE.fields.filter((field) => !field.hidden).map((field) => field.id);
    expect(visible).not.toContain("award");
    expect(visible).not.toContain("award_quote");
    expect(visible).not.toContain("award_emphasis");
    expect(visible).not.toContain("abstract_published");
    expect(PRESENTATIONS_TABLE.fields.find((field) => field.id === "presentation_pdf")).toMatchObject({ type: "evidence", required: true });
  });

  it("prior decision findings can support any criterion", () => {
    expect(PRIOR_FINDING_CRITERIA.map((option) => option.value)).toEqual(expect.arrayContaining(["judging", "authorship", "original_contributions", "major_significance"]));
    expect(PRIOR_FINDING_KINDS.map((option) => option.value)).toEqual(expect.arrayContaining(["meets_criterion", "partial_acknowledgment", "other_approval"]));
  });

  it("Judging is one page", () => {
    expect(listNavTasksFor("judging")).toEqual([]);
  });

  it("maps OpenAlex country codes", () => {
    expect(countryFromIso("SE")).toBe("Sweden");
  });
});

describe("prior USCIS findings are quoted where they belong", () => {
  it("adds the officer's finding to any criterion section, citing its own decision", async () => {
    const { draftSection } = await import("@/lib/drafting/engine");
    const { groupRowsByTable } = await import("@/lib/drafting/context");
    const { row, evidence } = await import("../helpers/factories");
    const finding = row({
      criterionKey: "records",
      tableKey: "prior_findings",
      values: {
        criterion: "sustained_acclaim",
        kind: "meets_criterion",
        quote: "As such, the submitted evidence meets this criterion.",
        quote_verification: "verified",
        decision_evidence: "ev-decision-2",
        source: "elpis",
      },
    });
    const draft = draftSection({
      criterionKey: "sustained_acclaim",
      profile: { fullName: "Dr. A Example", field: "biology", employer: null, jobTitle: null },
      inputs: {},
      rowsByTable: groupRowsByTable([finding]),
      evidence: [evidence({ id: "ev-decision-2", title: "Decision" })],
    });
    const text = JSON.stringify(draft.blocks);

    expect(text).toContain("USCIS has previously concluded that I met the criterion");
    expect(text).toContain("ev-decision-2");
  });
});
