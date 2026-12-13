import { describe, expect, it } from "vitest";
import { z } from "zod";
import { AddLayerTool } from "./add-layer.tool.js";
import { CreateAreaTool } from "./create-area.tool.js";
import { FindPlaceTool } from "./find-place.tool.js";
import { GetDatasetParametersTool } from "./get-dataset-parameters.tool.js";
import { OfferResultTool } from "./offer-result.tool.js";
import { RunCodeTool } from "./run-code.tool.js";
import { RunDatasetTool } from "./run-dataset.tool.js";
import { toolClasses } from "./tools.js";
import { UpdateAreaTool } from "./update-area.tool.js";
import { UpdateLayerTool } from "./update-layer.tool.js";

// Built without their services: only what the model is shown of each tool is read here.
const tools = [
  new GetDatasetParametersTool(undefined as never),
  new RunDatasetTool(undefined as never, undefined as never, undefined as never),
  new RunCodeTool(
    undefined as never,
    undefined as never,
    undefined as never,
    undefined as never,
    { get: () => "." } as never,
  ),
  new AddLayerTool(undefined as never, undefined as never, undefined as never, undefined as never, undefined as never),
  new UpdateLayerTool(undefined as never),
  new OfferResultTool(undefined as never, undefined as never, undefined as never, undefined as never),
  new FindPlaceTool(undefined as never),
  new CreateAreaTool(undefined as never, undefined as never),
  new UpdateAreaTool(undefined as never),
];

describe("the tools", () => {
  it("has an instance here for every tool in the list", () => {
    expect(tools.map((tool) => tool.constructor)).toEqual(toolClasses);
  });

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
