import { Logger, type MessageEvent } from "@nestjs/common";
import { Subject, type Observable } from "rxjs";
import { afterEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { streamTimings, toEventStream } from "./event-stream.js";

const tickSchema = z.object({ type: z.literal("tick"), count: z.number() });
type Tick = z.infer<typeof tickSchema>;

/** Subscribes as Nest does, recording what would be written and whether the stream has ended. */
function follow(stream: Observable<MessageEvent>) {
  const sent: MessageEvent[] = [];
  const state = { ended: false };
  const subscription = stream.subscribe({
    next: (message) => sent.push(message),
    complete: () => {
      state.ended = true;
    },
  });
  return { sent, state, subscription };
}

describe("toEventStream", () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("sends each event as the data of one message, without properties the schema does not declare", () => {
    const events = new Subject<Tick>();
    const { sent } = follow(toEventStream(events, tickSchema));

    events.next({ type: "tick", count: 1, internal: "secret" } as Tick);

    expect(sent).toEqual([{ data: { type: "tick", count: 1 } }]);
  });

  it("does not send an event that does not match the schema, and logs it", () => {
    const logged = vi.spyOn(Logger.prototype, "error").mockImplementation(() => undefined);
    const events = new Subject<Tick>();
    const { sent } = follow(toEventStream(events, tickSchema));

    events.next({ type: "tock", count: 1 } as unknown as Tick);
    events.next({ type: "tick", count: 2 });

    expect(sent).toEqual([{ data: { type: "tick", count: 2 } }]);
    expect(logged).toHaveBeenCalledOnce();
  });

  it("sends a heartbeat comment at each interval, and ends with the events", () => {
    vi.useFakeTimers();
    const events = new Subject<Tick>();
    const { sent, state } = follow(toEventStream(events, tickSchema));

    vi.advanceTimersByTime(streamTimings.heartbeatMs * 2);
    expect(sent).toEqual([{ comment: "heartbeat" }, { comment: "heartbeat" }]);

    events.complete();
    vi.advanceTimersByTime(streamTimings.heartbeatMs * 3);
    expect(sent).toHaveLength(2);
    expect(state.ended).toBe(true);
  });

  it("stops the heartbeat when the client goes away", () => {
    vi.useFakeTimers();
    const { sent, subscription } = follow(toEventStream(new Subject<Tick>(), tickSchema));

    subscription.unsubscribe();
    vi.advanceTimersByTime(streamTimings.heartbeatMs * 3);

    expect(sent).toEqual([]);
  });
});
