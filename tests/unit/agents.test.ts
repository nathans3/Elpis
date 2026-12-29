import { describe, expect, it } from "vitest";
import { listNavTasksFor, listTasksFor } from "@/lib/agents/catalog";
import { getCriterion, listCriteria } from "@/lib/criteria/registry";
import { draftTask } from "@/lib/drafting/engine";
import { groupRowsByTable } from "@/lib/drafting/context";
import { row } from "../helpers/factories";

describe("agent catalog", () => {
  it("shows sub-parts only for sections made of several different parts", () => {
    expect(listNavTasksFor("prospective_benefit")).toEqual([]);
    expect(listNavTasksFor("awards")).toEqual([]);
    // Judging is one page, like Continuing work: no separate parts.
    expect(listNavTasksFor("judging").map((task) => task.id)).toEqual([]);

    for (const criterion of listCriteria()) {
      expect(listNavTasksFor(criterion.key).length).not.toBe(1);
    }
  });

  it("splits originality and major significance into separate agents with nested tasks", () => {
    const original = listTasksFor("original_contributions").map((task) => task.id);
    const significance = listTasksFor("major_significance").map((task) => task.id);

    expect(original).toEqual([
      "media_novelty",
      "journals_original",
      "original_uscis",
      "funding_agencies",
    ]);
    expect(significance[0]).toBe("media_commentary");
    expect(significance).toContain("journals_significance");
    expect(significance).toContain("nobel_comparison");
    expect(getCriterion("membership")).toBeUndefined();
    expect(getCriterion("published_material")).toBeUndefined();
    expect(getCriterion("leading_role")).toBeUndefined();
    expect(getCriterion("high_remuneration")).toBeUndefined();
    expect(listCriteria().some((item) => item.key === "major_significance")).toBe(
      true,
    );
  });

  it("renders a live publications table from the records task", () => {
    const task = listTasksFor("authorship").find(
      (entry) => entry.id === "publications_table",
    )!;

    const draft = draftTask(task, {
      criterionKey: "authorship",
      profile: {
        fullName: "Dr. Test",
        field: "cell biology",
        employer: null,
        jobTitle: null,
      },
      inputs: {},
      rowsByTable: groupRowsByTable([
        row({
          criterionKey: "authorship",
          tableKey: "publications",
          values: { year: "2021", journal: "eLife", title: "A paper" },
          evidenceItemIds: [],
        }),
      ]),
      evidence: [],
    });

    expect(draft.blocks.some((block) => block.kind === "table")).toBe(true);
  });
});
