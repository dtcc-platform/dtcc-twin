import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import type { INestApplication } from "@nestjs/common";
import { chatStreamEventSchema, type ChatStreamEvent } from "@repo/contracts";
import type { App } from "supertest/types.js";

export type OpenStream = {
  status: number;
  contentType: string | null;
  /** The events received so far, in order. */
  events: ChatStreamEvent[];
  /** Everything received so far, comments included. */
  raw: () => string;
  /** Resolves when `count` events have arrived. */
  waitForEvents(count: number): Promise<void>;
  /** Resolves when the server closes the stream. */
  ended: Promise<void>;
  /** Disconnects, as a closed tab does. */
  close(): Promise<void>;
};

/** Opens a turn's stream over a real socket, so a test can look while it is still open. */
export async function openStream(
  app: INestApplication<App>,
  path: string,
  headers: Record<string, string> = {},
): Promise<OpenStream> {
  const { port } = (app.getHttpServer() as unknown as Server).address() as AddressInfo;

  const controller = new AbortController();
  const response = await fetch(`http://127.0.0.1:${String(port)}${path}`, { headers, signal: controller.signal });
  const events: ChatStreamEvent[] = [];
  let raw = "";
  let parsedTo = 0;
  let wake: () => void = () => undefined;

  const ended = (async () => {
    if (!response.body) return;
    const decoder = new TextDecoder();
    try {
      for await (const chunk of response.body) {
        raw += decoder.decode(chunk, { stream: true });
        let end: number;
        while ((end = raw.indexOf("\n\n", parsedTo)) !== -1) {
          const frame = raw.slice(parsedTo, end);
          parsedTo = end + 2;
          const data = frame
            .split("\n")
            .filter((line) => line.startsWith("data:"))
            .map((line) => line.slice(5).trim())
            .join("\n");
          if (data) events.push(chatStreamEventSchema.parse(JSON.parse(data)));
        }
        wake();
      }
    } catch {
      // Aborted by close().
    }
    wake();
  })();

  return {
    status: response.status,
    contentType: response.headers.get("content-type"),
    events,
    raw: () => raw,
    async waitForEvents(count) {
      const deadline = Date.now() + 5_000;
      while (events.length < count) {
        if (Date.now() > deadline) {
          throw new Error(`Expected ${String(count)} events, got ${String(events.length)}: ${JSON.stringify(events)}`);
        }
        await Promise.race([
          new Promise<void>((resolve) => {
            wake = resolve;
          }),
          new Promise<void>((resolve) => setTimeout(resolve, 100)),
        ]);
      }
    },
    ended,
    async close() {
      controller.abort();
      await ended;
    },
  };
}
