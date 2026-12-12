import type { AxiosInstance } from "axios";
import type { z } from "zod";

/**
 * The events in a server-sent event stream's body, as they arrive. A heartbeat, which is a comment, and an event
 * that does not match `schema` are skipped.
 */
export async function* readEvents<Event>(
  body: ReadableStream<Uint8Array>,
  schema: z.ZodType<Event>,
): AsyncGenerator<Event> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let pending = "";

  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) return;
      pending += decoder.decode(value, { stream: true });

      // A blank line ends an event; what follows the last one is still arriving.
      const frames = pending.split("\n\n");
      pending = frames.pop() ?? "";
      for (const frame of frames) {
        const event = parseFrame(frame, schema);
        if (event !== undefined) yield event;
      }
    }
  } finally {
    // Also when the caller stops reading: the connection is closed, not left open.
    void reader.cancel().catch(() => undefined);
  }
}

function parseFrame<Event>(frame: string, schema: z.ZodType<Event>): Event | undefined {
  const data = frame
    .split("\n")
    .filter((line) => line.startsWith("data:"))
    .map((line) => line.slice("data:".length).trim())
    .join("\n");
  if (data === "") return undefined;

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
  const response = await client.get<ReadableStream<Uint8Array>>(url, {
    adapter: "fetch",
    responseType: "stream",
    signal,
  });
  return readEvents(response.data, schema);
}
