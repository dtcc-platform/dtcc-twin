import { describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { createApiClient } from "./api-client.ts";
import { ApiError } from "./api-error.ts";
import { openEventStream, readEvents } from "./event-stream.ts";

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

function clientRouting(routes: Record<string, Response[]>) {
  const fetch = vi.fn<typeof globalThis.fetch>((input) => {
    const path = new URL(input instanceof Request ? input.url : input).pathname;
    const response = routes[path]?.shift();
    return response ? Promise.resolve(response) : Promise.reject(new Error(`No response queued for ${path}`));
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
