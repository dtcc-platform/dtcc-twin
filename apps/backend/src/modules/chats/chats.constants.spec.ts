import { describe, expect, it } from "vitest";
import { turnTimings } from "./chats.constants.js";

describe("turnTimings", () => {
  // The model's thinking is not streamed: it arrives in one piece once it is over, so a step that thinks is silent
  // until then. Two minutes is what a whole step was allowed before the silence limit replaced that limit.
  it("lets a step be silent for two minutes before it is given up", () => {
    expect(turnTimings.stepSilenceLimitMs).toBe(120_000);
  });
});
