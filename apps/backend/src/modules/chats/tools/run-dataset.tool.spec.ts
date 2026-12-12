import { BadRequestException, HttpException } from "@nestjs/common";
import type { Area, CreateJobBody, Dataset, Job } from "@repo/contracts";
import { describe, expect, it } from "vitest";
import { RunDatasetTool } from "./run-dataset.tool.js";
import type { ToolContext } from "./tool.js";

const centrum: Area = {
  id: "0199a6b4-7c1e-7d2a-9f3b-2c4d5e6f7a8b",
  versionId: "0199a6b4-7c1e-7d2a-9f3b-2c4d5e6f7a8c",
  name: "Centrum",
  box: { west: 11.965, south: 57.7, east: 11.9684, north: 57.7018 },
  visible: true,
  createdAt: "2026-12-12T10:00:00.000Z",
  updatedAt: "2026-12-12T10:00:00.000Z",
};

// A raster Dataset with two products: one drawn as an image or kept as tif, one only when sliced along z.
const smoke: Dataset = {
  name: "smoke",
  title: "Smoke",
  description: "A smoke simulation.",
  dataCategory: "derived",
  resultKind: "field",
  argsSchema: {
    type: "object",
    properties: { product: { type: "string", default: "raster" }, slice_axis: { type: "string", default: "x" } },
  },
  artifactFormats: [
    {
      product: "raster",
      formats: [
        { format: "tif", requires: {} },
        { format: "png", requires: {} },
      ],
    },
    { product: "slice", formats: [{ format: "png", requires: { slice_axis: "z" } }] },
  ],
  timeoutHint: null,
};

function setup(options: { refuse?: HttpException; noArea?: boolean } = {}) {
  const created: { userId: string; body: CreateJobBody }[] = [];
  const job = { id: "job-1", dataset: "smoke", artifactFormat: "png", completedAt: "2026-12-12T10:05:00.000Z" } as Job;
  const datasets = { get: () => Promise.resolve(smoke) };
  const jobs = {
    create: (userId: string, body: CreateJobBody) => {
      if (options.refuse) return Promise.reject(options.refuse);
      created.push({ userId, body });
      return Promise.resolve(job);
    },
  };
  const storage = { manifest: () => Promise.resolve({ title: "Smoke", artifacts: [] }) };
  const context = {
    userId: "user-1",
    areaName: "Centrum",
    signal: new AbortController().signal,
    area: () =>
      options.noArea ? Promise.reject(new BadRequestException("No area is open")) : Promise.resolve(centrum),
  } as unknown as ToolContext;
  return { tool: new RunDatasetTool(datasets as never, jobs as never, storage as never), context, created, job };
}

describe("run_dataset", () => {
  it("starts a job on the area's bounds for the user, with the format the map draws", async () => {
    const { tool, context, created, job } = setup();

    const started = await tool.execute({ dataset: "smoke" }, context);

    expect(started).toEqual({ job, about: 'smoke on "Centrum"' });
    expect(created).toHaveLength(1);
    expect(created[0]?.userId).toBe("user-1");
    expect(created[0]?.body).toMatchObject({ dataset: "smoke", artifactFormat: "png" });
    const bounds = created[0]?.body.parameters["bounds"] as number[];
    expect(bounds).toHaveLength(4);
    expect(bounds.every(Number.isInteger)).toBe(true);
  });

  it("asks for the named format, and for none when the product offers none with these parameters", async () => {
    const tif = setup();
    await tif.tool.execute({ dataset: "smoke", format: "tif" }, tif.context);
    expect(tif.created[0]?.body.artifactFormat).toBe("tif");

    // A slice along x has no file the browser can use: the job gives only its package.
    const slice = setup();
    await slice.tool.execute({ dataset: "smoke", parameters: { product: "slice" } }, slice.context);
    expect(slice.created[0]?.body).not.toHaveProperty("artifactFormat");
    expect(slice.created[0]?.body.parameters).toMatchObject({ product: "slice" });

    const alongZ = setup();
    await alongZ.tool.execute({ dataset: "smoke", parameters: { product: "slice", slice_axis: "z" } }, alongZ.context);
    expect(alongZ.created[0]?.body.artifactFormat).toBe("png");
  });

  it("refuses anything that would move the run off the area's box", async () => {
    const { tool, context, created } = setup();

    for (const name of ["bounds", "crs", "mesh_crs", "airquality_crs"]) {
      await expect(tool.execute({ dataset: "smoke", parameters: { [name]: "EPSG:32634" } }, context)).rejects.toThrow(
        `${name} cannot be set: a run is always on the area's own box`,
      );
    }
    expect(created).toEqual([]);
  });

  it("starts no job once the turn has been stopped", async () => {
    const { tool, context, created } = setup();
    const stopped = new AbortController();
    stopped.abort();

    await expect(tool.execute({ dataset: "smoke" }, { ...context, signal: stopped.signal })).rejects.toThrow();
    expect(created).toEqual([]);
  });

  it("refuses a format the product does not offer, a format sent as a parameter, and a run with no area", async () => {
    const { tool, context, created } = setup();

    await expect(tool.execute({ dataset: "smoke", format: "geojson" }, context)).rejects.toThrow(
      "smoke offers no geojson file with these parameters; it offers: tif, png",
    );
    await expect(tool.execute({ dataset: "smoke", parameters: { format: "tif" } }, context)).rejects.toThrow(
      "Set the format with `format`, not as a parameter",
    );
    const nowhere = setup({ noArea: true });
    await expect(nowhere.tool.execute({ dataset: "smoke" }, nowhere.context)).rejects.toThrow("No area is open");
    expect([...created, ...nowhere.created]).toEqual([]);
  });

  it("passes on the jobs service's refusal, such as the hourly limit", async () => {
    const limit = new HttpException("You can run up to 10 jobs an hour. Try again in 12 minutes.", 429);
    const { tool, context } = setup({ refuse: limit });

    await expect(tool.execute({ dataset: "smoke" }, context)).rejects.toBe(limit);
  });

  it("gives the completed job's id and whole manifest", async () => {
    const { tool, job } = setup();

    expect(await tool.completed(job)).toEqual({
      output: {
        result: "job-1",
        dataset: "smoke",
        format: "png",
        producedAt: "2026-12-12T10:05:00.000Z",
        manifest: { title: "Smoke", artifacts: [] },
      },
    });
  });

  it("takes a Dataset, and optionally an area, parameters and a format", () => {
    const { tool } = setup();

    expect(tool.input.safeParse({ dataset: "smoke" }).success).toBe(true);
    expect(tool.input.safeParse({ dataset: "smoke", area: "Haga", parameters: { a: 1 }, format: "tif" }).success).toBe(
      true,
    );
    expect(tool.input.safeParse({ area: "Haga" }).success).toBe(false);
    expect(tool.input.safeParse({ dataset: "smoke", bounds: [1, 2, 3, 4] }).success).toBe(false);
  });

  it("labels itself with the Dataset and the area it runs on", () => {
    const { tool, context } = setup();

    expect(tool.label({ dataset: "smoke" }, context)).toEqual({ text: "Running Smoke on Centrum", subject: "Smoke" });
    expect(tool.label({ dataset: "smoke", area: "Haga" }, context)).toEqual({
      text: "Running Smoke on Haga",
      subject: "Smoke",
    });
    expect(tool.label({ dataset: "smoke" }, { ...context, areaName: null })).toEqual({
      text: "Running Smoke",
      subject: "Smoke",
    });
  });
});
