import { describe, expect, it } from "vitest";
import { createLayerBodySchema, updateLayerBodySchema } from "./layers.js";

const jobId = "0199a6b4-7c1e-7d2a-9f3b-2c4d5e6f7a8c";

describe("createLayerBodySchema", () => {
  it("takes a job and a trimmed name", () => {
    expect(createLayerBodySchema.parse({ jobId, name: "  Urban heat  " })).toEqual({ jobId, name: "Urban heat" });
  });

  it("takes a color as #rrggbb, or none", () => {
    expect(createLayerBodySchema.parse({ jobId, name: "Heat", color: "#2563eb" }).color).toBe("#2563eb");
    expect(createLayerBodySchema.safeParse({ jobId, name: "Heat", color: "blue" }).success).toBe(false);
    expect(updateLayerBodySchema.safeParse({ color: "#2563e" }).success).toBe(false);
  });

  it("rejects a missing name or a job that isn't an id", () => {
    expect(createLayerBodySchema.safeParse({ jobId }).success).toBe(false);
    expect(createLayerBodySchema.safeParse({ jobId: "heat", name: "Urban heat" }).success).toBe(false);
  });

  it("takes an agent result in place of the job, and not both or neither", () => {
    expect(createLayerBodySchema.parse({ agentResultId: jobId, name: "Tall" })).toEqual({
      agentResultId: jobId,
      name: "Tall",
    });
    expect(createLayerBodySchema.safeParse({ jobId, agentResultId: jobId, name: "Tall" }).success).toBe(false);
    expect(createLayerBodySchema.safeParse({ name: "Tall" }).success).toBe(false);
  });

  it("takes no area and nothing else, since a layer never moves between areas", () => {
    expect(createLayerBodySchema.safeParse({ jobId, name: "Urban heat", areaId: jobId }).success).toBe(false);
  });
});

describe("updateLayerBodySchema", () => {
  it("takes a trimmed name, whether the layer is shown and its opacity, or none of them", () => {
    expect(updateLayerBodySchema.parse({ name: "  Heat  ", visible: false, opacity: 0.5 })).toEqual({
      name: "Heat",
      visible: false,
      opacity: 0.5,
    });
    expect(updateLayerBodySchema.parse({})).toEqual({});
  });

  it("rejects an opacity outside 0 to 1, and a different job", () => {
    expect(updateLayerBodySchema.safeParse({ opacity: 1.5 }).success).toBe(false);
    expect(updateLayerBodySchema.safeParse({ opacity: -0.1 }).success).toBe(false);
    expect(updateLayerBodySchema.safeParse({ jobId }).success).toBe(false);
  });
});
