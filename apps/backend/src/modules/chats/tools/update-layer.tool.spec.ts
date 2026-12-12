import { BadRequestException } from "@nestjs/common";
import type { Area, Layer, UpdateLayerBody } from "@repo/contracts";
import { describe, expect, it } from "vitest";
import type { ToolContext } from "./tool.js";
import { UpdateLayerTool } from "./update-layer.tool.js";

const centrum = { id: "area-1", name: "Centrum" } as Area;
const jobId = "0199a6b4-7c1e-7d2a-9f3b-2c4d5e6f7a80";

function setup(layers: Partial<Layer>[], options: { noArea?: boolean } = {}) {
  const updated: { id: string; changes: UpdateLayerBody }[] = [];
  const asked: (string | undefined)[] = [];
  const service = {
    list: () => Promise.resolve({ items: layers }),
    update: (_userId: string, id: string, changes: UpdateLayerBody) => {
      updated.push({ id, changes });
      return Promise.resolve({ id, ...changes });
    },
  };
  const context = {
    signal: new AbortController().signal,
    userId: "user-1",
    area: (name?: string) => {
      asked.push(name);
      return options.noArea ? Promise.reject(new BadRequestException("No area is open")) : Promise.resolve(centrum);
    },
  } as ToolContext;
  return { tool: new UpdateLayerTool(service as never), context, updated, asked };
}

describe("update_layer", () => {
  const buildings = { id: "layer-1", jobId, name: "Buildings", visible: true };
  const trees = { id: "layer-2", jobId: "job-2", name: "Trees", visible: true };

  it("hides the open area's layer of that name, whatever its case", async () => {
    const { tool, context, updated, asked } = setup([buildings, trees]);

    const result = await tool.execute({ layer: "buildings", shown: false }, context);

    expect(asked).toEqual([undefined]);
    expect(updated).toEqual([{ id: "layer-1", changes: { visible: false } }]);
    expect(result).toEqual({ output: 'Hidden on "Centrum": "Buildings". Nothing was removed.' });
  });

  it("shows a layer named by its result, on the area that is named", async () => {
    const { tool, context, updated, asked } = setup([{ ...buildings, visible: false }, trees]);

    const result = await tool.execute({ layer: jobId, area: "Centrum", shown: true }, context);

    expect(asked).toEqual(["Centrum"]);
    expect(updated).toEqual([{ id: "layer-1", changes: { visible: true } }]);
    expect(result).toEqual({ output: 'Shown on "Centrum": "Buildings".' });
  });

  it("refuses a name that several layers have, and says how to tell them apart", async () => {
    const second = { ...buildings, id: "layer-3", jobId: "job-3" };
    const { tool, context, updated } = setup([buildings, second]);

    await expect(tool.execute({ layer: "Buildings", shown: false }, context)).rejects.toThrow(
      `"Centrum" has 2 layers named "Buildings". Name one by its result: "Buildings" [result ${jobId}], "Buildings" [result job-3]`,
    );
    expect(updated).toEqual([]);

    // Named by its result, only that one changes.
    await tool.execute({ layer: "job-3", shown: false }, context);
    expect(updated).toEqual([{ id: "layer-3", changes: { visible: false } }]);
  });

  it("refuses a layer the area does not have, and says which it has", async () => {
    const { tool, context, updated } = setup([buildings, trees]);

    await expect(tool.execute({ layer: "Roads", shown: false }, context)).rejects.toThrow(
      '"Centrum" has no layer named "Roads". Its layers: "Buildings", "Trees"',
    );
    expect(updated).toEqual([]);
  });

  it("refuses when there is no area to look in", async () => {
    const { tool, context } = setup([], { noArea: true });

    await expect(tool.execute({ layer: "Buildings", shown: false }, context)).rejects.toThrow("No area is open");
  });

  it("needs a layer and whether it is shown", () => {
    const { tool } = setup([]);

    expect(tool.input.safeParse({ layer: "Buildings", shown: true }).success).toBe(true);
    expect(tool.input.safeParse({ layer: "Buildings" }).success).toBe(false);
    expect(tool.input.safeParse({ layer: "Buildings", shown: true, opacity: 0.5 }).success).toBe(false);
  });
});
