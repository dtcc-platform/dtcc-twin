import { ConfigService } from "@nestjs/config";
import { Test } from "@nestjs/testing";
import { beforeAll, describe, expect, it } from "vitest";
import { z } from "zod";
import type { Tool } from "./tool.js";
import { toolClasses, toolProviders } from "./tools.js";

// Built with mocked services: only what the model is shown of each tool is read here.
let tools: Tool[];

beforeAll(async () => {
  const module = await Test.createTestingModule({ providers: toolProviders })
    .useMocker((token) => (token === ConfigService ? { get: () => "." } : {}))
    .compile();
  tools = toolClasses.map((toolClass) => module.get<Tool>(toolClass));
});

describe("the tools", () => {
  it("gives each a name of its own that every provider accepts, and a description", () => {
    const names = tools.map((tool) => tool.name);

    expect(new Set(names).size).toBe(names.length);
    for (const tool of tools) {
      expect(tool.name).toMatch(/^[a-z][a-z0-9_]{0,63}$/);
      expect(tool.description.length).toBeGreaterThan(20);
    }
  });

  it("gives each an input that converts to a JSON Schema of an object", () => {
    for (const tool of tools) {
      const schema = z.toJSONSchema(tool.input);

      expect(schema.type).toBe("object");
      expect(schema.properties).toBeDefined();
    }
  });
});
