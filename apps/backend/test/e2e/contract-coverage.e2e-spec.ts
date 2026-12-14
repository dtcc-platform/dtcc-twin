import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  SerializeOptions,
  Sse,
  StreamableFile,
  type MessageEvent,
  type Type,
} from "@nestjs/common";
import { DiscoveryModule, DiscoveryService } from "@nestjs/core";
import { EMPTY, type Observable } from "rxjs";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { EventStreamResponse } from "../../src/common/decorators/event-stream-response.decorator.js";
import { FileResponse } from "../../src/common/decorators/file-response.decorator.js";
import { createTestApp } from "../helpers/create-test-app.js";
import { findContractViolations } from "../helpers/route-contract.js";

@Controller("broken")
class BrokenController {
  @Get()
  list(): string[] {
    return [];
  }

  @Post(":id")
  create(@Param("id") id: string, @Body() body: unknown): { id: string; body: unknown } {
    return { id, body };
  }

  @Get("options")
  @SerializeOptions({})
  options(): string[] {
    return [];
  }

  @Delete(":id")
  @HttpCode(HttpStatus.NO_CONTENT)
  remove(): null {
    return null;
  }

  // Not a violation: a file has no schema, and @FileResponse declares it instead.
  @Get("file")
  @FileResponse("application/zip")
  file(): StreamableFile {
    return new StreamableFile(new Uint8Array());
  }

  // Not a violation: a stream's events have a schema, and @EventStreamResponse declares it.
  @Sse("stream")
  @EventStreamResponse(z.object({ type: z.literal("tick") }))
  stream(): Observable<MessageEvent> {
    return EMPTY;
  }
}

describe("Contract coverage", () => {
  it("names each route that skips a response or request schema", () => {
    expect(findContractViolations([BrokenController])).toEqual([
      "GET /api/broken declares no response schema (@Serialize)",
      "POST /api/broken/:id declares no response schema (@Serialize)",
      "POST /api/broken/:id @Param at index 0 declares no schema",
      "POST /api/broken/:id @Body at index 1 declares no schema",
      "GET /api/broken/options declares no response schema (@Serialize)",
    ]);
  });

  it("finds no such route in the app", async () => {
    const app = await createTestApp({ imports: [DiscoveryModule] });
    const controllers = app
      .get(DiscoveryService)
      .getControllers()
      .flatMap((wrapper) => (wrapper.metatype ? [wrapper.metatype as Type] : []));
    await app.close();

    expect(controllers.length).toBeGreaterThan(0);
    expect(findContractViolations(controllers)).toEqual([]);
  });
});
