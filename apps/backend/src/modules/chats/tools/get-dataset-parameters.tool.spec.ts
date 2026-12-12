import { NotFoundException } from "@nestjs/common";
import type { Dataset } from "@repo/contracts";
import { describe, expect, it } from "vitest";
import { GetDatasetParametersTool } from "./get-dataset-parameters.tool.js";

const buildings: Dataset = {
  name: "buildings",
  title: "Buildings",
  description: "Buildings with their heights.",
  dataCategory: "derived",
  resultKind: "features",
  argsSchema: {
    type: "object",
    properties: {
      bounds: { type: "array" },
      format: { type: "string" },
      crs: { type: "string", default: "EPSG:3006" },
      airquality_crs: { type: "string" },
      smallest_building_size: { type: "number", default: 15 },
      output_dir: { type: "string" },
    },
    required: ["bounds", "output_dir"],
  },
  artifactFormats: [],
  timeoutHint: null,
};

function toolWith(dataset: Dataset | undefined): GetDatasetParametersTool {
  const datasets = {
    get: (name: string) =>
      dataset ? Promise.resolve(dataset) : Promise.reject(new NotFoundException(`Dataset ${name} not found`)),
  };
  return new GetDatasetParametersTool(datasets as never);
}

describe("get_dataset_parameters", () => {
  it("returns the Dataset's parameters as the Engine lists them, without what a run sets itself", async () => {
    const { output } = await toolWith(buildings).execute({ dataset: "buildings" });

    expect(output).toEqual({
      name: "buildings",
      title: "Buildings",
      description: "Buildings with their heights.",
      parameters: {
        type: "object",
        // What the Engine refuses, such as output_dir, is still listed: the Engine says so when it is sent.
        properties: { smallest_building_size: { type: "number", default: 15 }, output_dir: { type: "string" } },
        required: ["output_dir"],
      },
    });
  });

  it("refuses a Dataset the catalogue does not have", async () => {
    await expect(toolWith(undefined).execute({ dataset: "castles" })).rejects.toThrow("Dataset castles not found");
  });

  it("takes a Dataset's name and nothing else", () => {
    const tool = toolWith(buildings);

    expect(tool.input.safeParse({ dataset: "buildings" }).success).toBe(true);
    expect(tool.input.safeParse({}).success).toBe(false);
    expect(tool.input.safeParse({ dataset: "buildings", area: "Centrum" }).success).toBe(false);
  });

  it("labels itself with the Dataset's name in words", () => {
    expect(toolWith(buildings).label({ dataset: "building_footprints" })).toEqual({
      text: "Looking up Building footprints",
    });
  });
});
