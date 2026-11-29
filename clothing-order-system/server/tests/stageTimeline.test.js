import { describe, it, expect } from "@jest/globals";
import { buildStageStates } from "../src/utils/stageTimeline.js";
import { SKIP_EMBROIDERY_SEQUENCE } from "../src/constants/production.js";

describe("buildStageStates", () => {
  it("returns only this clothing type's path, led by Received", () => {
    const stages = buildStageStates([], SKIP_EMBROIDERY_SEQUENCE);
    expect(stages.map((s) => s.stage)).toEqual(["RECEIVED", ...SKIP_EMBROIDERY_SEQUENCE]);
    expect(stages.find((s) => s.stage === "EMBROIDERY")).toBeUndefined();
    expect(stages.find((s) => s.stage === "FRINGE_TWISTING")).toBeUndefined();
  });

  it("has no Received step for a garment sent straight out (trouser)", () => {
    const seq = ["SEWING_CUTTING", "FINAL_SEWING", "FINISHING", "SHOWROOM"];
    const stages = buildStageStates([], seq, { offSiteStages: ["SEWING_CUTTING", "FINAL_SEWING", "FINISHING"] });
    expect(stages.map((s) => s.stage)).toEqual(seq);
  });

  it("names who did each step", () => {
    const stages = buildStageStates([], SKIP_EMBROIDERY_SEQUENCE, { doneBy: new Map([["SEWING_CUTTING", "Abebe"]]) });
    expect(stages.find((s) => s.stage === "SEWING_CUTTING").doneBy).toBe("Abebe");
  });

  it("marks Received waiting, then completed", async () => {
    const stages = buildStageStates([], SKIP_EMBROIDERY_SEQUENCE);
    expect(stages.find((s) => s.stage === "RECEIVED").status).toBe("waiting");
    const now = new Date();
    const received = buildStageStates([{ stage: "RECEIVED", checkedInAt: now, checkedOutAt: now }], SKIP_EMBROIDERY_SEQUENCE);
    expect(received.find((s) => s.stage === "RECEIVED").status).toBe("completed");
    expect(stages.find((s) => s.stage === "SEWING_CUTTING").status).toBe("next");
  });

  it("marks overdue next stages as blocked", () => {
    const yesterday = new Date(Date.now() - 24 * 60 * 60 * 1000);
    const stages = buildStageStates([], SKIP_EMBROIDERY_SEQUENCE, { dueDate: yesterday });
    expect(stages.find((s) => s.stage === "SEWING_CUTTING").status).toBe("blocked");
  });

  it("shows in-progress duration and completed worker wait", () => {
    const t0 = new Date(Date.now() - 3 * 60 * 60 * 1000);
    const t1 = new Date(Date.now() - 2 * 60 * 60 * 1000);
    const stages = buildStageStates(
      [
        {
          id: "cp1",
          stage: "SEWING_CUTTING",
          checkedInAt: t0,
          checkedOutAt: t1
        }
      ],
      SKIP_EMBROIDERY_SEQUENCE
    );
    const sewing = stages.find((s) => s.stage === "SEWING_CUTTING");
    const next = stages.find((s) => s.stage === "FINAL_SEWING");
    expect(sewing.status).toBe("completed");
    expect(sewing.durationMs).toBeGreaterThan(0);
    expect(next.status).toBe("next");
    expect(next.waitingMs).toBeGreaterThan(0);
  });
});
