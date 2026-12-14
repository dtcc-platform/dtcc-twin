import { applyDecorators, SetMetadata } from "@nestjs/common";
import { ApiOkResponse } from "@nestjs/swagger";
import type { z } from "zod";

export const EVENT_STREAM_RESPONSE_KEY = "eventStreamResponse";

/**
 * Declares that an `@Sse()` handler answers with server-sent events of this shape, in place of `@Serialize`. The
 * handler returns `toEventStream(events, schema)`, which checks each one.
 */
export function EventStreamResponse(schema: z.ZodType) {
  return applyDecorators(
    SetMetadata(EVENT_STREAM_RESPONSE_KEY, schema),
    ApiOkResponse({ content: { "text/event-stream": { schema: { type: "string" } } } }),
  );
}
