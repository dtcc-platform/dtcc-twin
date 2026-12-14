import { afterEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { createApiClient } from "./api-client.ts";
import { ApiError } from "./api-error.ts";
import { followEventStream, openEventStream, readEvents } from "./event-stream.ts";

const eventSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("text"), text: z.string() }),
  z.object({ type: z.literal("start-over") }),
  z.object({ type: z.literal("finished"), outcome: z.enum(["done", "failed"]) }),
]);

const encoder = new TextEncoder();

/** A response body that arrives in exactly these pieces. */
function bodyOf(...pieces: string[]): ReadableStream<BufferSource> {
  return new ReadableStream({
    start(controller) {
      for (const piece of pieces) controller.enqueue(encoder.encode(piece));
      controller.close();
    },
  });
}

async function collect<Event>(events: AsyncIterable<Event>): Promise<Event[]> {
  const collected: Event[] = [];
  for await (const event of events) collected.push(event);
  return collected;
}

describe("readEvents", () => {
  it("skips an event that does not match the schema, and one that is not JSON", async () => {
    const body = bodyOf(
      'data: {"type":"thinking","text":"hidden"}\n\n',
      "data: not json\n\n",
      'data: {"type":"text","text":"Hi"}\n\n',
    );

    expect(await collect(readEvents(body, eventSchema))).toEqual([{ type: "text", text: "Hi" }]);
  });

  it("closes the connection when the caller stops reading", async () => {
    const cancel = vi.fn<() => void>();
    const body = new ReadableStream<BufferSource>({
      start(controller) {
        controller.enqueue(encoder.encode('data: {"type":"text","text":"Hi"}\n\n'));
      },
      cancel,
    });

    for await (const event of readEvents(body, eventSchema)) {
      expect(event).toEqual({ type: "text", text: "Hi" });
      break;
    }

    await vi.waitFor(() => {
      expect(cancel).toHaveBeenCalled();
    });
  });
});

/** A client whose requests get the path's next queued response; an `Error` is a request that gets none. */
function clientRouting(routes: Record<string, (Response | Error)[]>, onRequest?: () => void) {
  const fetch = vi.fn<typeof globalThis.fetch>((input) => {
    onRequest?.();
    const path = new URL(input instanceof Request ? input.url : input).pathname;
    const response = routes[path]?.shift() ?? new Error(`No response queued for ${path}`);
    return response instanceof Error ? Promise.reject(response) : Promise.resolve(response);
  });
  return createApiClient({ baseURL: "http://api.test/api", adapter: "fetch", env: { fetch } });
}

function streamResponse(...pieces: string[]): Response {
  return new Response(bodyOf(...pieces), { status: 200, headers: { "Content-Type": "text/event-stream" } });
}

function errorResponse(status: number, code: string, message: string): Response {
  return new Response(JSON.stringify({ error: { status, code, message, requestId: "r" } }), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

describe("openEventStream", () => {
  it("resolves once the stream is open, with its events to read", async () => {
    const client = clientRouting({ "/api/turns/1/stream": [streamResponse('data: {"type":"text","text":"Hi"}\n\n')] });

    const events = await openEventStream(client, "/turns/1/stream", eventSchema, new AbortController().signal);

    expect(await collect(events)).toEqual([{ type: "text", text: "Hi" }]);
  });

  it("rejects an error response with an ApiError carrying the error body", async () => {
    const client = clientRouting({ "/api/turns/1/stream": [errorResponse(404, "NOT_FOUND", "Turn 1 not found")] });

    const error = await openEventStream(client, "/turns/1/stream", eventSchema, new AbortController().signal).catch(
      (caught: unknown) => caught,
    );

    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({ status: 404, message: "Turn 1 not found", body: { code: "NOT_FOUND" } });
  });

  it("refreshes an expired login and then streams", async () => {
    const client = clientRouting({
      "/api/turns/1/stream": [
        errorResponse(401, "UNAUTHORIZED", "Unauthorized"),
        streamResponse('data: {"type":"text","text":"Hi"}\n\n'),
      ],
      "/api/auth/refresh": [new Response(null, { status: 204 })],
    });

    const events = await openEventStream(client, "/turns/1/stream", eventSchema, new AbortController().signal);

    expect(await collect(events)).toEqual([{ type: "text", text: "Hi" }]);
  });
});

describe("followEventStream", () => {
  type Event = z.infer<typeof eventSchema>;

  const path = "/api/turns/1/stream";
  const stream = { url: "/turns/1/stream", schema: eventSchema, isLast: (event: Event) => event.type === "finished" };
  const hi = 'data: {"type":"text","text":"Hi"}\n\n';
  const finished = 'data: {"type":"finished","outcome":"done"}\n\n';
  const hiEvent = { type: "text", text: "Hi" };
  const finishedEvent = { type: "finished", outcome: "done" };

  /** Follows the stream, noting what the handlers are told and how long the pause before each new connection was. */
  function follow(responses: (Response | Error)[], signal = new AbortController().signal) {
    const told: unknown[] = [];
    const pauses: number[] = [];
    let lostAt: number | undefined;
    const client = clientRouting({ [path]: responses }, () => {
      if (lostAt !== undefined) pauses.push(Date.now() - lostAt);
    });
    const done = followEventStream(
      client,
      stream,
      {
        onOpen: () => told.push("open"),
        onEvent: (event) => told.push(event),
        onLost: () => {
          told.push("lost");
          lostAt = Date.now();
        },
      },
      signal,
    );
    return { told, pauses, done };
  }

  /** Lets the pauses pass until the following is over. */
  async function over(done: Promise<void>): Promise<void> {
    const following = { over: false };
    void done.then(() => {
      following.over = true;
    });
    while (!following.over) await vi.advanceTimersByTimeAsync(500);
  }

  function useFakeTimers() {
    // Only the clock and the pauses: the streams and the requests run on the real event loop.
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
  }

  afterEach(() => {
    vi.useRealTimers();
  });

  it("reports a connection and its events up to the last one", async () => {
    const { told, done } = follow([streamResponse(hi, finished, hi)]);

    await done;

    expect(told).toEqual(["open", hiEvent, finishedEvent]);
  });

  it("connects again when the connection is lost, after a pause that doubles from 1 s to 10 s", async () => {
    useFakeTimers();
    const down = () => errorResponse(502, "BAD_GATEWAY", "Bad gateway");
    const { told, pauses, done } = follow([
      // Closed before the last event.
      streamResponse(hi),
      new Error("Network error"),
      down(),
      down(),
      down(),
      down(),
      // A connection that is made starts the pauses over.
      streamResponse(hi),
      streamResponse(hi, finished),
    ]);

    await over(done);

    expect(pauses).toEqual([1000, 2000, 4000, 8000, 10_000, 10_000, 1000]);
    expect(told).toEqual([
      "open",
      hiEvent,
      ...Array.from({ length: 6 }, () => "lost"),
      "open",
      hiEvent,
      "lost",
      "open",
      hiEvent,
      finishedEvent,
    ]);
  });

  it("gives up on a refusal", async () => {
    useFakeTimers();
    const { told, pauses, done } = follow([
      streamResponse(hi),
      errorResponse(404, "NOT_FOUND", "Turn 1 not found"),
      streamResponse(hi, finished),
    ]);

    await over(done);

    expect(told).toEqual(["open", hiEvent, "lost"]);
    expect(pauses).toEqual([1000]);
  });

  it("stops when aborted while the stream is open", async () => {
    const controller = new AbortController();
    // Stays open, and fails when the request is aborted, as a fetched body does.
    const body = new ReadableStream<BufferSource>({
      start(source) {
        source.enqueue(encoder.encode(hi));
        controller.signal.addEventListener("abort", () => {
          source.error(controller.signal.reason);
        });
      },
    });
    const { told, pauses, done } = follow([new Response(body), streamResponse(hi, finished)], controller.signal);
    await vi.waitFor(() => {
      expect(told).toEqual(["open", hiEvent]);
    });

    controller.abort();
    await done;

    expect(told).toEqual(["open", hiEvent]);
    expect(pauses).toEqual([]);
  });

  it.each(["onOpen", "onEvent"] as const)("fails, without connecting again, when %s throws", async (handler) => {
    const requests = vi.fn<() => void>();
    const client = clientRouting({ [path]: [streamResponse(hi), streamResponse(hi, finished)] }, requests);
    const bug = new Error("A bug in the handler");
    const handlers = { onOpen: () => undefined, onEvent: () => undefined, onLost: () => undefined };

    const done = followEventStream(
      client,
      stream,
      {
        ...handlers,
        [handler]: () => {
          throw bug;
        },
      },
      new AbortController().signal,
    );

    await expect(done).rejects.toBe(bug);
    expect(requests).toHaveBeenCalledTimes(1);
  });

  /** A body that stays open, sends what the test sends, and fails when `signal` aborts, as a fetched body does. */
  function openBody(signal: AbortSignal) {
    let source: ReadableStreamDefaultController<BufferSource> | undefined;
    const body = new ReadableStream<BufferSource>({
      start(controller) {
        source = controller;
        signal.addEventListener("abort", () => {
          controller.error(signal.reason);
        });
      },
    });
    const send = (piece: string) => {
      source?.enqueue(encoder.encode(piece));
    };
    return { response: new Response(body), send };
  }

  it("connects again when nothing has arrived for 45 s", async () => {
    useFakeTimers();
    const silent = openBody(new AbortController().signal);
    silent.send(hi);
    const { told, done } = follow([silent.response, streamResponse(hi, finished)]);
    await vi.waitFor(() => {
      expect(told).toEqual(["open", hiEvent]);
    });

    await vi.advanceTimersByTimeAsync(44_000);
    expect(told).toEqual(["open", hiEvent]);
    await vi.advanceTimersByTimeAsync(1000);
    await over(done);

    expect(told).toEqual(["open", hiEvent, "lost", "open", hiEvent, finishedEvent]);
  });

  it("keeps a connection that sends only heartbeats", async () => {
    useFakeTimers();
    const quiet = openBody(new AbortController().signal);
    const { told, done } = follow([quiet.response]);
    await vi.waitFor(() => {
      expect(told).toEqual(["open"]);
    });

    for (let beat = 0; beat < 6; beat++) {
      await vi.advanceTimersByTimeAsync(20_000);
      quiet.send(": heartbeat\n\n");
    }
    quiet.send(finished);
    await done;

    expect(told).toEqual(["open", finishedEvent]);
  });

  it("stops cleanly when aborted while waiting for something to arrive", async () => {
    useFakeTimers();
    const controller = new AbortController();
    const silent = openBody(controller.signal);
    const { told, pauses, done } = follow([silent.response, streamResponse(hi, finished)], controller.signal);
    await vi.waitFor(() => {
      expect(told).toEqual(["open"]);
    });

    await vi.advanceTimersByTimeAsync(30_000);
    controller.abort();
    await done;

    expect(told).toEqual(["open"]);
    expect(pauses).toEqual([]);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("stops when aborted during a pause", async () => {
    useFakeTimers();
    const controller = new AbortController();
    const requests = vi.fn<() => void>();
    const client = clientRouting({ [path]: [streamResponse(hi), streamResponse(hi, finished)] }, requests);
    const onOpen = vi.fn<() => void>();

    const done = followEventStream(
      client,
      stream,
      {
        onOpen,
        onEvent: () => undefined,
        onLost: () => {
          controller.abort();
        },
      },
      controller.signal,
    );
    await over(done);

    expect(requests).toHaveBeenCalledTimes(1);
    expect(onOpen).toHaveBeenCalledTimes(1);
  });
});
