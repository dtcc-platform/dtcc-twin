import type { Offer } from "@repo/contracts";
import { describe, expect, it } from "vitest";
import { answerOffers } from "./answer-offers.js";
import type { StoredToolCall } from "./chats.repository.js";

const jobA = "0199a6b4-7c1e-7d2a-9f3b-2c4d5e6f7a80";
const jobB = "0199a6b4-7c1e-7d2a-9f3b-2c4d5e6f7a81";
const areaId = "0199a6b4-7c1e-7d2a-9f3b-2c4d5e6f7a82";

function call(extra: Partial<StoredToolCall>): StoredToolCall {
  return { id: "call", name: "run_dataset", input: {}, output: "", isError: false, position: 0, ...extra };
}

function offersOf(jobId: string): Offer[] {
  return [
    { kind: "show-on-map", jobId, areaId, layerName: "Buildings", title: "Buildings" },
    { kind: "download-package", jobId, title: "Buildings" },
  ];
}

describe("answerOffers", () => {
  it("gathers what the turn's tool calls offer, in the order they were made", () => {
    expect(answerOffers([call({ offers: offersOf(jobA) }), call({}), call({ offers: offersOf(jobB) })])).toEqual([
      ...offersOf(jobA),
      ...offersOf(jobB),
    ]);
  });

  it("offers a thing once, however many calls came to the same result", () => {
    expect(answerOffers([call({ offers: offersOf(jobA) }), call({ offers: offersOf(jobA) })])).toEqual(offersOf(jobA));
  });

  it("leaves the map off for a result the turn itself put there", () => {
    const calls = [call({ offers: offersOf(jobA) }), call({ offers: offersOf(jobB) }), call({ drawn: jobA })];

    expect(answerOffers(calls)).toEqual([
      { kind: "download-package", jobId: jobA, title: "Buildings" },
      ...offersOf(jobB),
    ]);
  });

  it("offers nothing when no call offered anything", () => {
    expect(answerOffers([call({}), call({ drawn: jobA })])).toEqual([]);
  });
});
