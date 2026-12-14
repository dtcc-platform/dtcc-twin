import type { AxiosInstance } from "axios";
import { EventSourceParserStream } from "eventsource-parser/stream";
import type { z } from "zod";

/**
 * The events in a server-sent event stream's body, as they arrive. A heartbeat, which is a comment, and an event
 * that does not match `schema` are skipped.
 */
export async function* readEvents<Event>(
  body: ReadableStream<BufferSource>,
  schema: z.ZodType<Event>,
): AsyncGenerator<Event> {
  const reader = body.pipeThrough(new TextDecoderStream()).pipeThrough(new EventSourceParserStream()).getReader();

  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) return;
      const event = parseEvent(value.data, schema);
      if (event !== undefined) yield event;
    }
  } finally {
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
