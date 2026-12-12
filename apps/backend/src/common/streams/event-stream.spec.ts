import { EventEmitter } from "node:events";
import { Logger } from "@nestjs/common";
import type { Response } from "express";
import { afterEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { openEventStream, streamTimings } from "./event-stream.js";

const tickSchema = z.object({ type: z.literal("tick"), count: z.number() });

/** The part of an Express response the stream uses, recording what is written. */
function fakeResponse() {
  const written: string[] = [];
  const headers: Record<string, string> = {};
  const response = Object.assign(new EventEmitter(), {
    status: () => response,
    set: (values: Record<string, string>) => {
      Object.assign(headers, values);
      return response;
    },
    flushHeaders: () => undefined,
    write: (chunk: string) => written.push(chunk),
    end: vi.fn(),
  });
  return { response: response as unknown as Response, written, headers, end: response.end };
}

describe("openEventStream", () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("answers as an event stream that proxies must not buffer", () => {
    const { response, headers } = fakeResponse();

    openEventStream(response, tickSchema);

    expect(headers).toMatchObject({ "Content-Type": "text/event-stream", "X-Accel-Buffering": "no" });
  });

  it("writes each event as one data frame, without properties the schema does not declare", () => {
    const { response, written } = fakeResponse();
    const stream = openEventStream(response, tickSchema);

    stream.send({ type: "tick", count: 1, internal: "secret" } as z.infer<typeof tickSchema>);

    expect(written).toEqual(['data: {"type":"tick","count":1}\n\n']);
  });

  it("does not send an event that does not match the schema, and logs it", () => {
    const logged = vi.spyOn(Logger.prototype, "error").mockImplementation(() => undefined);
    const { response, written } = fakeResponse();
    const stream = openEventStream(response, tickSchema);

    stream.send({ type: "tock", count: 1 } as unknown as z.infer<typeof tickSchema>);
    stream.send({ type: "tick", count: 2 });

    expect(written).toEqual(['data: {"type":"tick","count":2}\n\n']);
    expect(logged).toHaveBeenCalledOnce();
  });

  it("sends a heartbeat comment after each silence, until the stream ends", () => {
    vi.useFakeTimers();
    const { response, written, end } = fakeResponse();
    const stream = openEventStream(response, tickSchema);

    vi.advanceTimersByTime(streamTimings.heartbeatMs * 2);
    expect(written).toEqual([": heartbeat\n\n", ": heartbeat\n\n"]);

    // An event restarts the wait.
    vi.advanceTimersByTime(streamTimings.heartbeatMs - 1);
    stream.send({ type: "tick", count: 1 });
    vi.advanceTimersByTime(streamTimings.heartbeatMs - 1);
    expect(written).toHaveLength(3);

    stream.end();
    vi.advanceTimersByTime(streamTimings.heartbeatMs * 3);
    expect(written).toHaveLength(3);
    expect(end).toHaveBeenCalledOnce();
  });

  it("stops the heartbeat when the client goes away", () => {
    vi.useFakeTimers();
    const { response, written } = fakeResponse();
    openEventStream(response, tickSchema);

    response.emit("close");
    vi.advanceTimersByTime(streamTimings.heartbeatMs * 3);

    expect(written).toEqual([]);
  });
});
