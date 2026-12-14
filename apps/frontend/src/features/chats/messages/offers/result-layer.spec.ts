import type { Layer } from "@repo/contracts";
import { describe, expect, it } from "vitest";
import { resultLayer, type MapOffer } from "./result-layer.ts";

const areaId = "0199a6b4-7c1e-7d2a-9f3b-2c4d5e6f7a80";
const jobId = "0199a6b4-7c1e-7d2a-9f3b-2c4d5e6f7a81";
const otherJobId = "0199a6b4-7c1e-7d2a-9f3b-2c4d5e6f7a82";
const agentResultId = "0199a6b4-7c1e-7d2a-9f3b-2c4d5e6f7a83";

const ofJob: MapOffer = { kind: "show-on-map", jobId, areaId, title: "Buildings", layerName: "Buildings" };
const ofAgentResult: MapOffer = {
  kind: "show-agent-result-on-map",
  agentResultId,
  areaId,
  title: "Tall buildings",
  layerName: "Tall buildings",
};

function layer(id: string, source: { jobId: string } | { agentResultId: string }, visible: boolean): Layer {
  return {
    id,
    areaId,
    jobId: null,
    agentResultId: null,
    ...source,
    name: "Buildings",
    visible,
    opacity: 1,
    color: "#3b82f6",
    createdAt: "2026-12-14T10:00:00.000Z",
    updatedAt: "2026-12-14T10:00:00.000Z",
  };
}

describe("resultLayer", () => {
  it("is none when the area has no layer of the result", () => {
    expect(resultLayer([layer("l1", { jobId: otherJobId }, true)], ofJob)).toBeUndefined();
  });

  it("is the result's layer, shown or hidden", () => {
    const shown = layer("l1", { jobId }, true);
    const hidden = layer("l2", { jobId }, false);

    expect(resultLayer([layer("l0", { jobId: otherJobId }, true), shown], ofJob)).toBe(shown);
    expect(resultLayer([layer("l0", { jobId: otherJobId }, true), hidden], ofJob)).toBe(hidden);
  });

  it("is a shown layer when the result has several, so a hidden one beside it does not count", () => {
    const shown = layer("l2", { jobId }, true);

    expect(resultLayer([layer("l1", { jobId }, false), shown], ofJob)).toBe(shown);
  });

  it("is the first added when every layer of the result is hidden", () => {
    const first = layer("l1", { jobId }, false);

    expect(resultLayer([first, layer("l2", { jobId }, false)], ofJob)).toBe(first);
  });

  it("finds the layer of a file the agent made by the file", () => {
    const made = layer("l2", { agentResultId }, false);

    expect(resultLayer([layer("l1", { jobId }, true), made], ofAgentResult)).toBe(made);
  });
});
