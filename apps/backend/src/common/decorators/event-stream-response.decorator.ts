import { applyDecorators, SetMetadata } from "@nestjs/common";
import { ApiOkResponse } from "@nestjs/swagger";
import type { z } from "zod";

export const EVENT_STREAM_RESPONSE_KEY = "eventStreamResponse";

/**
 * Declares that a handler answers with a stream of server-sent events of this shape, in place of `@Serialize`.
 * The handler takes `@Res()` and writes them with `openEventStream(response, schema)`, which checks each one.
 */
export function EventStreamResponse(schema: z.ZodType) {
  return applyDecorators(
    SetMetadata(EVENT_STREAM_RESPONSE_KEY, schema),
    ApiOkResponse({ content: { "text/event-stream": { schema: { type: "string" } } } }),
  );
}
