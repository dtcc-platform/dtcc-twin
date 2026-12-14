import type { AxiosInstance } from "axios";
import { EventSourceParserStream } from "eventsource-parser/stream";
import type { z } from "zod";
import { ApiError } from "./api-error.ts";

// The server sends a heartbeat every 20 s, so a connection silent this long is lost even if it looks open.
const silenceLimitMs = 45_000;

/**
 * The events in a server-sent event stream's body, as they arrive. A heartbeat, which is a comment, and an event
 * that does not match `schema` are skipped. Fails when nothing has arrived for 45 s.
 */
export async function* readEvents<Event>(
  body: ReadableStream<BufferSource>,
  schema: z.ZodType<Event>,
): AsyncGenerator<Event> {
  let silence: ReturnType<typeof setTimeout> | undefined;
  const waitForBytes = (controller: TransformStreamDefaultController<BufferSource>) => {
    clearTimeout(silence);
    silence = setTimeout(() => {
      controller.error(new Error("The event stream went silent"));
    }, silenceLimitMs);
  };
  const reader = body
    .pipeThrough(
      new TransformStream<BufferSource, BufferSource>({
        start: waitForBytes,
        transform(chunk, controller) {
          waitForBytes(controller);
          controller.enqueue(chunk);
        },
      }),
    )
    .pipeThrough(new TextDecoderStream())
    .pipeThrough(new EventSourceParserStream())
    .getReader();

  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) return;
      const event = parseEvent(value.data, schema);
      if (event !== undefined) yield event;
    }
  } finally {
    clearTimeout(silence);
    // Also when the caller stops reading: the connection is closed, not left open.
    void reader.cancel().catch(() => undefined);
  }
}

function parseEvent<Event>(data: string, schema: z.ZodType<Event>): Event | undefined {
  try {
    const parsed = schema.safeParse(JSON.parse(data));
    return parsed.success ? parsed.data : undefined;
  } catch {
    return undefined;
  }
}

/**
 * Opens an event stream route and resolves once it answers, with its events to read. Through the client, not
 * `EventSource`, so an expired login is renewed first and a refusal is an `ApiError` like any other.
 */
export async function openEventStream<Event>(
  client: AxiosInstance,
  url: string,
  schema: z.ZodType<Event>,
  signal: AbortSignal,
): Promise<AsyncGenerator<Event>> {
  // Only axios's fetch adapter hands over the body while it is still arriving.
  const response = await client.get<ReadableStream<BufferSource>>(url, {
    adapter: "fetch",
    responseType: "stream",
    signal,
  });
  return readEvents(response.data, schema);
}

/** What the following of a stream reports. */
export type EventStreamHandlers<Event> = {
  /** A connection is made. */
  onOpen: () => void;
  onEvent: (event: Event) => void;
  /** The connection was lost, or closed before the last event: it is made again after a pause. */
  onLost: () => void;
};

const maxPauseMs = 10_000;

/**
 * Follows an event stream route up to the event `isLast` names, connecting again when the connection is lost: after
 * 1 s at first, doubling to 10 s until a connection is made. Gives up on a refusal, an `ApiError` below 500, and
 * when `signal` aborts. An error thrown by a handler rejects.
 */
export async function followEventStream<Event>(
  client: AxiosInstance,
  { url, schema, isLast }: { url: string; schema: z.ZodType<Event>; isLast: (event: Event) => boolean },
  { onOpen, onEvent, onLost }: EventStreamHandlers<Event>,
  signal: AbortSignal,
): Promise<void> {
  let pauseMs = 1000;
  for (;;) {
    let events: AsyncGenerator<Event> | undefined;
    try {
      // After an abort this fails at once, without a request.
      events = await openEventStream(client, url, schema, signal);
    } catch (error) {
      if (error instanceof ApiError && error.status < 500) return;
    }
    if (events) {
      onOpen();
      pauseMs = 1000;
      for await (const event of untilLost(events)) {
        onEvent(event);
        if (isLast(event)) return;
      }
    }
    if (signal.aborted) return;
    onLost();
    // Not cut short by an abort: the next round ends the loop, with nothing done.
    await new Promise((resolve) => setTimeout(resolve, pauseMs));
    pauseMs = Math.min(pauseMs * 2, maxPauseMs);
  }
}

/** The events up to a failure to read them, which ends them like a lost connection. */
async function* untilLost<Event>(events: AsyncGenerator<Event>): AsyncGenerator<Event> {
  try {
    yield* events;
  } catch {
    return;
  }
}
