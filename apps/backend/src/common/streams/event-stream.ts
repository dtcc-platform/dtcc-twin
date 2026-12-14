import { Logger, type MessageEvent } from "@nestjs/common";
import { EMPTY, mergeMap, Observable, of } from "rxjs";
import type { z } from "zod";

/** How often a heartbeat is sent. A plain object, so a test can shorten it. */
export const streamTimings = { heartbeatMs: 20_000 };

const logger = new Logger("EventStream");

/**
 * What an `@Sse()` handler declared with `@EventStreamResponse(schema)` returns: each event that matches the schema
 * as a message, one that doesn't logged and not sent, and a heartbeat at each interval, a comment that clients skip:
 * proxies close a silent response.
 */
export function toEventStream<Event extends object>(
  events: Observable<Event>,
  schema: z.ZodType<Event>,
): Observable<MessageEvent> {
  const messages = events.pipe(
    mergeMap((event) => {
      const parsed = schema.safeParse(event);
      if (parsed.success) return of({ data: parsed.data });
      logger.error(`An event that does not match its schema was not sent: ${parsed.error.message}`);
      return EMPTY;
    }),
  );
  return new Observable<MessageEvent>((subscriber) => {
    const heartbeat = setInterval(() => {
      subscriber.next({ comment: "heartbeat" });
    }, streamTimings.heartbeatMs);
    subscriber.add(() => {
      clearInterval(heartbeat);
    });
    subscriber.add(messages.subscribe(subscriber));
  });
}
