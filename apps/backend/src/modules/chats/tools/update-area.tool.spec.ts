import { BadRequestException } from "@nestjs/common";
import type { Area, UpdateAreaBody } from "@repo/contracts";
import { describe, expect, it } from "vitest";
import type { ToolContext } from "./tool.js";
import { UpdateAreaTool } from "./update-area.tool.js";

const centrum = { id: "area-1", name: "Centrum", visible: true } as Area;

function setup(options: { noArea?: boolean } = {}) {
  const updated: { id: string; changes: UpdateAreaBody }[] = [];
  const asked: (string | undefined)[] = [];
  const areas = {
    update: (_userId: string, id: string, changes: UpdateAreaBody) => {
      updated.push({ id, changes });
      return Promise.resolve({ ...centrum, ...changes });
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
  return { tool: new UpdateAreaTool(areas as never), context, updated, asked };
}

describe("update_area", () => {
  it("renames the open area", async () => {
    const { tool, context, updated, asked } = setup();

    const result = await tool.execute({ name: "City centre" }, context);

    expect(asked).toEqual([undefined]);
    expect(updated).toEqual([{ id: "area-1", changes: { name: "City centre" } }]);
    expect(result).toEqual({ output: 'The area "Centrum" is now named "City centre".' });
  });

  it("hides and shows the area that is named", async () => {
    const { tool, context, updated, asked } = setup();

    const hidden = await tool.execute({ area: "Centrum", shown: false }, context);
    const shown = await tool.execute({ area: "Centrum", shown: true }, context);

    expect(asked).toEqual(["Centrum", "Centrum"]);
    expect(updated.map(({ changes }) => changes)).toEqual([{ visible: false }, { visible: true }]);
    expect(hidden).toEqual({ output: 'The area "Centrum" is hidden. Nothing was removed.' });
    expect(shown).toEqual({ output: 'The area "Centrum" is shown.' });
  });

  it("does both in one call", async () => {
    const { tool, context, updated } = setup();

    const result = await tool.execute({ name: "City centre", shown: false }, context);

    expect(updated).toEqual([{ id: "area-1", changes: { name: "City centre", visible: false } }]);
    expect(result).toEqual({
      output: 'The area "Centrum" is now named "City centre". It is hidden. Nothing was removed.',
    });
  });

  it("refuses when there is no such area", async () => {
    const { tool, context, updated } = setup({ noArea: true });

    await expect(tool.execute({ shown: false }, context)).rejects.toThrow("No area is open");
    expect(updated).toEqual([]);
  });

  it("needs a new name or whether it is shown", () => {
    const { tool } = setup();

    expect(tool.input.safeParse({ name: "City centre" }).success).toBe(true);
    expect(tool.input.safeParse({ shown: true }).success).toBe(true);
    expect(tool.input.safeParse({ area: "Centrum" }).success).toBe(false);
    expect(tool.input.safeParse({ name: "" }).success).toBe(false);
    expect(tool.input.safeParse({ shown: true, box: {} }).success).toBe(false);
  });
});
