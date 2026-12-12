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
function bodyOf(...pieces: (string | Uint8Array)[]): ReadableStream<Uint8Array> {
  return new ReadableStream({
    start(controller) {
      for (const piece of pieces) controller.enqueue(typeof piece === "string" ? encoder.encode(piece) : piece);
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
  it("yields each event in order", async () => {
    const body = bodyOf(
      'data: {"type":"text","text":"There are "}\n\n',
      'data: {"type":"text","text":"35 Datasets."}\n\ndata: {"type":"finished","outcome":"done"}\n\n',
    );

    expect(await collect(readEvents(body, eventSchema))).toEqual([
      { type: "text", text: "There are " },
      { type: "text", text: "35 Datasets." },
      { type: "finished", outcome: "done" },
    ]);
  });

  it("joins an event that arrives split across pieces, even inside a character", async () => {
    const bytes = encoder.encode('data: {"type":"text","text":"Göteborg"}\n\n');
    // The cut falls inside "ö", which is two bytes.
    const cut = bytes.indexOf(0xc3) + 1;

    const events = await collect(readEvents(bodyOf(bytes.slice(0, cut), bytes.slice(cut, -1), "\n"), eventSchema));

    expect(events).toEqual([{ type: "text", text: "Göteborg" }]);
  });

  it("skips a heartbeat, which is a comment and not an event", async () => {
    const body = bodyOf(': heartbeat\n\ndata: {"type":"text","text":"Hi"}\n\n: heartbeat\n\n');

    expect(await collect(readEvents(body, eventSchema))).toEqual([{ type: "text", text: "Hi" }]);
  });

  it("skips an event that does not match the schema, and one that is not JSON", async () => {
    const body = bodyOf(
      'data: {"type":"thinking","text":"hidden"}\n\n',
      "data: not json\n\n",
      'data: {"type":"text","text":"Hi"}\n\n',
    );

    expect(await collect(readEvents(body, eventSchema))).toEqual([{ type: "text", text: "Hi" }]);
  });

  it("yields start over as an event of its own", async () => {
    const body = bodyOf(
      'data: {"type":"text","text":"Old"}\n\ndata: {"type":"start-over"}\n\ndata: {"type":"text","text":"New"}\n\n',
    );

    expect((await collect(readEvents(body, eventSchema))).map((event) => event.type)).toEqual([
      "text",
      "start-over",
      "text",
    ]);
  });

  it("drops an event the stream ended in the middle of", async () => {
    const body = bodyOf('data: {"type":"text","text":"Hi"}\n\ndata: {"type":"te');

    expect(await collect(readEvents(body, eventSchema))).toEqual([{ type: "text", text: "Hi" }]);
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
