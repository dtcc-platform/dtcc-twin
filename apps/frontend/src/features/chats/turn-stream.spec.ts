import type { ChatTurn, ChatTurnState } from "@repo/contracts";
import { describe, expect, it } from "vitest";
import {
  answeringTurnId,
  idleTurnStream,
  reduceTurnStream,
  type TurnStream,
  type TurnStreamEvent,
} from "./turn-stream.ts";

const startedAt = "2026-12-14T10:00:00.000Z";
const buildings = { id: "call-1", label: "Running Buildings on Centrum", subject: "Buildings", startedAt };
const trees = { id: "call-2", label: "Running Trees on Centrum", subject: "Trees", startedAt };

function after(...events: TurnStreamEvent[]): TurnStream {
  return events.reduce(reduceTurnStream, idleTurnStream);
}

describe("reduceTurnStream", () => {
  it("adds text to the text so far", () => {
    const stream = after({ type: "text", text: "There are " }, { type: "text", text: "35 Datasets." });

    expect(stream).toEqual({ text: "There are 35 Datasets.", tools: [], reconnecting: false });
  });

  it("lists the running tools in the order they started", () => {
    const stream = after({ type: "tool-started", ...buildings }, { type: "tool-started", ...trees });

    expect(stream.tools).toEqual([buildings, trees]);
  });

  it("takes a finished tool off the list by its id, whichever ends first", () => {
    const stream = after(
      { type: "tool-started", ...buildings },
      { type: "tool-started", ...trees },
      { type: "tool-finished", id: "call-1" },
    );

    expect(stream.tools).toEqual([trees]);
  });

  it("shows only the current step: a new one drops the text and the running tools", () => {
    const stream = after(
      { type: "text", text: "Let me run that." },
      { type: "tool-started", ...buildings },
      { type: "step-started" },
      { type: "text", text: "Done." },
    );

    expect(stream).toEqual({ text: "Done.", tools: [], reconnecting: false });
  });

  it("keeps the answer while the connection is being made again", () => {
    const stream = after({ type: "text", text: "There are " }, { type: "disconnected" });

    expect(stream).toEqual({ text: "There are ", tools: [], reconnecting: true });
  });

  it("starts the answer again on a new connection, which replays it", () => {
    const stream = after(
      { type: "text", text: "There are " },
      { type: "tool-started", ...buildings },
      { type: "disconnected" },
      { type: "connected" },
      { type: "text", text: "There are " },
    );

    expect(stream).toEqual({ text: "There are ", tools: [], reconnecting: false });
  });

  it("keeps the answer when the turn has finished", () => {
    const stream = after({ type: "text", text: "Done." }, { type: "finished", outcome: "done" });

    expect(stream).toEqual({ text: "Done.", tools: [], reconnecting: false });
  });
});

describe("answeringTurnId", () => {
  function turn(id: string, state: ChatTurnState): ChatTurn {
    return {
      id,
      chatId: "0199a6b4-7c1e-7d2a-9f3b-2c4d5e6f7a8b",
      state,
      question: "How many Datasets are there?",
      context: { projectId: null, projectName: null, versionId: null, versionName: null, areaId: null, areaName: null },
      answer: state === "done" || state === "failed" ? "There are 35 Datasets." : null,
      offers: [],
      createdAt: "2026-12-14T10:00:00.000Z",
      updatedAt: "2026-12-14T10:00:00.000Z",
    };
  }

  it.each(["queued", "running"] as const)("is the last turn while it is %s", (state) => {
    expect(answeringTurnId([turn("t1", "done"), turn("t2", state)])).toBe("t2");
  });

  it.each(["done", "failed"] as const)("is none once the last turn is %s", (state) => {
    expect(answeringTurnId([turn("t1", "done"), turn("t2", state)])).toBeNull();
  });

  it("is none in a chat without turns", () => {
    expect(answeringTurnId([])).toBeNull();
  });
});
