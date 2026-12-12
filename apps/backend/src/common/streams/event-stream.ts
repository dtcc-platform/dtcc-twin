import { Logger } from "@nestjs/common";
import type { Response } from "express";
import type { z } from "zod";

/** How long a stream may stay silent before a heartbeat is sent. A plain object, so a test can shorten it. */
export const streamTimings = { heartbeatMs: 20_000 };

const logger = new Logger("EventStream");

export type EventStream<Event> = {
  /** Sends the event if it matches the schema; one that doesn't is logged and not sent. */
  send(event: Event): void;
  end(): void;
};

/**
 * Starts a server-sent event stream on `response`, for a handler declared with `@EventStreamResponse(schema)`.
 * While nothing is sent it writes a heartbeat, a comment that clients skip: proxies close a silent response.
 */
export function openEventStream<Event>(response: Response, schema: z.ZodType<Event>): EventStream<Event> {
  response.status(200).set({
    "Content-Type": "text/event-stream",
    "Cache-Control": "no-cache, no-transform",
    // nginx buffers a proxied response unless told not to.
    "X-Accel-Buffering": "no",
  });
  response.flushHeaders();

  let heartbeat: NodeJS.Timeout;
  const beat = (): void => {
    clearTimeout(heartbeat);
    heartbeat = setTimeout(() => {
      response.write(": heartbeat\n\n");
      beat();
    }, streamTimings.heartbeatMs);
  };
  beat();
  response.on("close", () => {
    clearTimeout(heartbeat);
  });

  return {
    send(event) {
      const parsed = schema.safeParse(event);
      if (!parsed.success) {
        logger.error(`An event that does not match its schema was not sent: ${parsed.error.message}`);
        return;
      }
      response.write(`data: ${JSON.stringify(parsed.data)}\n\n`);
      beat();
    },
    end() {
      clearTimeout(heartbeat);
      response.end();
    },
  };
}
