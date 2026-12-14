import type { ChatStreamEvent } from "@repo/contracts";
import type { Observable } from "rxjs";
import { afterEach, describe, expect, it, vi } from "vitest";
import { TurnStreams } from "./turn-streams.js";

const turnId = "turn-1";
const areaId = "0199a6b4-7c1e-7d2a-9f3b-2c4d5e6f7a81";

/** Subscribes as a stream route does, recording what it receives and whether it has ended. */
function follow(events: Observable<ChatStreamEvent>) {
  const received: ChatStreamEvent[] = [];
  const state = { ended: false };
  const subscription = events.subscribe({
    next: (event) => received.push(event),
    complete: () => {
      state.ended = true;
    },
  });
  return { received, state, subscription };
}

describe("TurnStreams", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("gives a late follower every event so far, then each new one, and ends after finished", () => {
    const streams = new TurnStreams();
    streams.add(turnId, { type: "step-started" });
    streams.add(turnId, { type: "text", text: "There are " });

    const late = follow(streams.follow(turnId));
    expect(late.received).toEqual([{ type: "step-started" }, { type: "text", text: "There are " }]);

    streams.add(turnId, { type: "text", text: "9." });
    streams.add(turnId, { type: "finished", outcome: "done" });

    expect(late.received.slice(2)).toEqual([
      { type: "text", text: "9." },
      { type: "finished", outcome: "done" },
    ]);
    expect(late.state.ended).toBe(true);
  });

  it("tells only the followers open at the time which area a tool created, never a replay", () => {
    const streams = new TurnStreams();
    const before = follow(streams.follow(turnId));
    streams.add(turnId, { type: "tool-finished", id: "call-1", createdAreaId: areaId });

    // Connects between two created areas: the first is a replay, the second happens while it is open.
    const between = follow(streams.follow(turnId));
    streams.add(turnId, { type: "tool-finished", id: "call-2", createdAreaId: areaId });
    const after = follow(streams.follow(turnId));

    expect(before.received).toEqual([
      { type: "tool-finished", id: "call-1", createdAreaId: areaId },
      { type: "tool-finished", id: "call-2", createdAreaId: areaId },
    ]);
    expect(between.received).toEqual([
      { type: "tool-finished", id: "call-1" },
      { type: "tool-finished", id: "call-2", createdAreaId: areaId },
    ]);
    expect(after.received).toEqual([
      { type: "tool-finished", id: "call-1" },
      { type: "tool-finished", id: "call-2" },
    ]);
  });

  it("forgets a turn a minute after it finished", () => {
    vi.useFakeTimers();
    const streams = new TurnStreams();
    streams.add(turnId, { type: "finished", outcome: "done" });

    vi.advanceTimersByTime(59_000);
    expect(streams.has(turnId)).toBe(true);
    vi.advanceTimersByTime(1_000);
    expect(streams.has(turnId)).toBe(false);
  });

  it("ends the followers of a turn that is closed, and forgets it", () => {
    const streams = new TurnStreams();
    streams.add(turnId, { type: "text", text: "Hi" });
    const open = follow(streams.follow(turnId));

    streams.close(turnId);

    expect(open.state.ended).toBe(true);
    expect(streams.has(turnId)).toBe(false);
  });

  it("ends every open follower on shutdown", () => {
    const streams = new TurnStreams();
    const first = follow(streams.follow(turnId));
    const second = follow(streams.follow("turn-2"));

    streams.beforeApplicationShutdown();

    expect(first.state.ended).toBe(true);
    expect(second.state.ended).toBe(true);
  });

  it("goes on for the other followers when one disconnects", () => {
    const streams = new TurnStreams();
    const leaving = follow(streams.follow(turnId));
    const staying = follow(streams.follow(turnId));

    leaving.subscription.unsubscribe();
    streams.add(turnId, { type: "text", text: "Hi" });

    expect(leaving.received).toEqual([]);
    expect(staying.received).toEqual([{ type: "text", text: "Hi" }]);
  });
});
