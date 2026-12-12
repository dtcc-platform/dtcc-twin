import { NotFoundException } from "@nestjs/common";
import type { Area, CreateAreaBody, SavedArea } from "@repo/contracts";
import { describe, expect, it } from "vitest";
import { CreateAreaTool } from "./create-area.tool.js";
import type { ToolContext } from "./tool.js";

const versionId = "0199a6b4-7c1e-7d2a-9f3b-2c4d5e6f7a8c";
// About 200 m across, in central Gothenburg.
const box = { west: 11.965, south: 57.7, east: 11.9684, north: 57.7018 };
// About 6 km by 6 km: above the limit.
const largeBox = { west: 11.9, south: 57.67, east: 12.0, north: 57.724 };

function setup(options: { saved?: Partial<SavedArea>[]; versionId?: string | null } = {}) {
  const created: { versionId: string; body: CreateAreaBody }[] = [];
  const areas = {
    create: (_userId: string, toVersionId: string, body: CreateAreaBody) => {
      if (toVersionId !== versionId) return Promise.reject(new NotFoundException(`Version ${toVersionId} not found`));
      created.push({ versionId: toVersionId, body });
      return Promise.resolve({ id: "area-9", versionId, name: body.name ?? "Area 1", box: body.box } as Area);
    },
  };
  const savedAreas = {
    list: () => Promise.resolve({ items: options.saved ?? [] }),
    findByName: (_userId: string, name: string) =>
      Promise.resolve((options.saved ?? []).filter((saved) => saved.name?.toLowerCase() === name.toLowerCase())),
  };
  const context = {
    signal: new AbortController().signal,
    userId: "user-1",
    versionId: options.versionId === undefined ? versionId : options.versionId,
  } as ToolContext;
  return { tool: new CreateAreaTool(areas as never, savedAreas as never), context, created };
}

describe("create_area", () => {
  it("creates an area in the open version from a box, and says which area was created", async () => {
    const { tool, context, created } = setup();

    const result = await tool.execute({ name: "Chalmers", box }, context);

    expect(created).toEqual([{ versionId, body: { name: "Chalmers", box } }]);
    expect(result).toEqual({
      output: expect.stringMatching(
        /^Created the area "Chalmers", [\d.]+ (m²|km²)\. The workspace opens it for the user when they are watching this answer, so their next question is about it\.$/,
      ) as string,
      createdAreaId: "area-9",
    });
  });

  it("leaves the name to the workspace when none is given", async () => {
    const { tool, context, created } = setup();

    const result = await tool.execute({ box }, context);

    expect(created).toEqual([{ versionId, body: { box } }]);
    expect(result.output).toMatch(/^Created the area "Area 1"/);
  });

  it("creates one from the user's saved area of that name, with its name unless another is given", async () => {
    const saved = [
      { id: "saved-1", name: "Old town", area: { west: 1, south: 2, east: 1.001, north: 2.001 } },
      { id: "saved-2", name: "Campus", area: box },
    ];
    const { tool, context, created } = setup({ saved });

    await tool.execute({ savedArea: "campus" }, context);
    await tool.execute({ savedArea: "Campus", name: "Chalmers" }, context);

    expect(created.map(({ body }) => body)).toEqual([
      { name: "Campus", box },
      { name: "Chalmers", box },
    ]);
  });

  it("refuses a saved area the user does not have, and says which they have", async () => {
    const { tool, context, created } = setup({ saved: [{ id: "saved-2", name: "Campus", area: box }] });

    await expect(tool.execute({ savedArea: "Harbour" }, context)).rejects.toThrow(
      'You have no saved area named "Harbour". Your saved areas: "Campus"',
    );
    expect(created).toEqual([]);
  });

  it("refuses an area above 25 km², from a box or from a saved area", async () => {
    const { tool, context, created } = setup({ saved: [{ id: "saved-3", name: "Region", area: largeBox }] });

    await expect(tool.execute({ box: largeBox }, context)).rejects.toThrow(/above the 25 km² limit/);
    await expect(tool.execute({ savedArea: "Region" }, context)).rejects.toThrow(/above the 25 km² limit/);
    expect(created).toEqual([]);
  });

  it("refuses a box the workspace shows as above 25 km², though it is smaller on the ground", async () => {
    // Near Gothenburg: 25.04 km² as the workspace measures an area, by its EPSG:3006 bounds; under 23 km² on the ground.
    const atTheLimit = { west: 11.9297735, south: 57.6785, east: 12.0102265, north: 57.7215 };
    const { tool, context, created } = setup();

    await expect(tool.execute({ box: atTheLimit }, context)).rejects.toThrow(
      "This area would be 25.04 km², above the 25 km² limit for an area",
    );
    expect(created).toEqual([]);
  });

  it("measures a box far from Sweden as it lies on the ground: a large one is refused, a small one created", async () => {
    // Two degrees a side on the equator, about 49,000 km²; and about 300 m a side in Singapore.
    const farAndLarge = { west: 104, south: -1, east: 106, north: 1 };
    const farAndSmall = { west: 103.853, south: 1.2855, east: 103.8557, north: 1.2882 };
    const { tool, context, created } = setup({ saved: [{ id: "saved-4", name: "Far away", area: farAndLarge }] });

    await expect(tool.execute({ box: farAndLarge }, context)).rejects.toThrow(/above the 25 km² limit/);
    await expect(tool.execute({ savedArea: "Far away" }, context)).rejects.toThrow(/above the 25 km² limit/);
    const result = await tool.execute({ name: "Marina Bay", box: farAndSmall }, context);

    expect(created).toEqual([{ versionId, body: { name: "Marina Bay", box: farAndSmall } }]);
    expect(result.output).toMatch(/^Created the area "Marina Bay", 0\.09 km²\./);
  });

  it("refuses a saved area whose coordinates are not on Earth", async () => {
    const offEarth = { west: 11.9, south: 95, east: 12, north: 96 };
    const { tool, context, created } = setup({ saved: [{ id: "saved-8", name: "Nowhere", area: offEarth }] });

    await expect(tool.execute({ savedArea: "Nowhere" }, context)).rejects.toThrow("This is not a box an area can have");
    expect(created).toEqual([]);
  });

  it("refuses a saved area whose box is not one", async () => {
    const flat = { west: 11.97, south: 57.7, east: 11.97, north: 57.7018 };
    const { tool, context, created } = setup({ saved: [{ id: "saved-5", name: "Flat", area: flat }] });

    await expect(tool.execute({ savedArea: "Flat" }, context)).rejects.toThrow("This is not a box an area can have");
    expect(created).toEqual([]);
  });

  it("refuses a saved area's name that several have, and says so", async () => {
    const saved = [
      { id: "saved-6", name: "Campus", area: box },
      { id: "saved-7", name: "campus", area: largeBox },
    ];
    const { tool, context, created } = setup({ saved });

    await expect(tool.execute({ savedArea: "Campus" }, context)).rejects.toThrow(
      /^You have 2 saved areas named "Campus": "Campus" \([\d.]+ (m²|km²)\), "campus" \([\d.]+ (m²|km²)\)\. Ask the user to rename one, or for its coordinates$/,
    );
    expect(created).toEqual([]);
  });

  it("refuses when no version is open", async () => {
    const { tool, context, created } = setup({ versionId: null });

    await expect(tool.execute({ box }, context)).rejects.toThrow(
      "No project is open, so there is nowhere to create an area",
    );
    expect(created).toEqual([]);
  });

  it("needs exactly one of a saved area and a box, and a box that is one", () => {
    const { tool } = setup();

    expect(tool.input.safeParse({ box }).success).toBe(true);
    expect(tool.input.safeParse({ savedArea: "Campus" }).success).toBe(true);
    expect(tool.input.safeParse({}).success).toBe(false);
    expect(tool.input.safeParse({ box, savedArea: "Campus" }).success).toBe(false);
    expect(tool.input.safeParse({ box: { ...box, east: box.west } }).success).toBe(false);
    expect(tool.input.safeParse({ box, versionId }).success).toBe(false);
  });
});
