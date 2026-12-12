import { BadRequestException, HttpException } from "@nestjs/common";
import type { Area, CreateJobBody, Dataset, Job } from "@repo/contracts";
import { describe, expect, it } from "vitest";
import { RunDatasetTool } from "./run-dataset.tool.js";
import type { StartedByTurn } from "../chat-turns.table.js";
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

type Options = {
  refuse?: HttpException;
  noArea?: boolean;
  /** The user's earlier job that asked for the same, if any. */
  earlier?: Job;
  /** The jobs the turn has started already, and in which start of it. */
  startedByTurn?: StartedByTurn[];
  /** Which start of the turn this is. */
  attempt?: number;
  /** What the job that gets created is, beyond a smoke run with a png file. */
  job?: Partial<Job>;
};

function setup(options: Options = {}) {
  const created: { userId: string; body: CreateJobBody }[] = [];
  const startedByTurn = [...(options.startedByTurn ?? [])];
  const job = {
    id: "job-1",
    dataset: "smoke",
    artifactFormat: "png",
    completedAt: "2026-12-12T10:05:00.000Z",
    ...options.job,
  } as Job;
  const datasets = { get: () => Promise.resolve(smoke) };
  const jobs = {
    create: (userId: string, body: CreateJobBody) => {
      if (options.refuse) return Promise.reject(options.refuse);
      created.push({ userId, body });
      return Promise.resolve(job);
    },
    findSame: () => Promise.resolve(options.earlier),
    get: (_userId: string, id: string) =>
      options.earlier?.id === id ? Promise.resolve(options.earlier) : Promise.reject(new Error(`No job ${id}`)),
  };
  const storage = { manifest: () => Promise.resolve({ title: "Smoke", artifacts: [] }) };
  const context = {
    userId: "user-1",
    areaName: "Centrum",
    signal: new AbortController().signal,
    attempt: options.attempt ?? 1,
    startedJobs: () => Promise.resolve([...startedByTurn]),
    jobStarted: (jobId: string) => {
      const kept = startedByTurn.filter(({ id }) => id !== jobId);
      startedByTurn.splice(0, startedByTurn.length, ...kept, { id: jobId, attempt: options.attempt ?? 1 });
      return Promise.resolve();
    },
    area: () =>
      options.noArea ? Promise.reject(new BadRequestException("No area is open")) : Promise.resolve(centrum),
  } as unknown as ToolContext;
  const tool = new RunDatasetTool(datasets as never, jobs as never, storage as never);
  return { tool, context, created, job, startedByTurn };
}

/** A job the turn started for smoke on Centrum with no parameters set, as `execute` would have. */
async function ownJob(state: Job["state"]): Promise<Job> {
  const { tool, context, created } = setup();
  await tool.execute({ dataset: "smoke" }, context);
  const body = created[0]?.body;
  return {
    id: "job-0",
    dataset: "smoke",
    parameters: body?.parameters,
    artifactFormat: body?.artifactFormat ?? null,
    state,
  } as Job;
}

describe("run_dataset", () => {
  it("starts a job on the area's bounds for the user, with the format the map draws", async () => {
    const { tool, context, created, job } = setup();

    const started = await tool.execute({ dataset: "smoke" }, context);

    expect(started).toMatchObject({ job, about: 'smoke on "Centrum"' });
    expect(started).not.toHaveProperty("reused");
    expect(created).toHaveLength(1);
    expect(created[0]?.userId).toBe("user-1");
    expect(created[0]?.body).toMatchObject({ dataset: "smoke", artifactFormat: "png" });
    const bounds = created[0]?.body.parameters["bounds"] as number[];
    expect(bounds).toHaveLength(4);
    expect(bounds.every(Number.isInteger)).toBe(true);
  });

  it("offers the result for the map of its area and as downloads, by what its file is", async () => {
    const title = 'Smoke on "Centrum"';
    const png = setup();
    expect((await png.tool.execute({ dataset: "smoke" }, png.context)).offers).toEqual([
      { kind: "show-on-map", jobId: "job-1", areaId: centrum.id, layerName: "Smoke", title },
      { kind: "download-package", jobId: "job-1", title },
      { kind: "download-artifact", jobId: "job-1", format: "png", title },
    ]);

    // The map draws no tif: it is a download only.
    const tif = setup({ job: { artifactFormat: "tif" } });
    const tifOffers = (await tif.tool.execute({ dataset: "smoke", format: "tif" }, tif.context)).offers ?? [];
    expect(tifOffers.map((offer) => offer.kind)).toEqual(["download-package", "download-artifact"]);

    const none = setup({ job: { artifactFormat: null } });
    const packageOnly = await none.tool.execute({ dataset: "smoke", parameters: { product: "slice" } }, none.context);
    expect(packageOnly.offers).toEqual([{ kind: "download-package", jobId: "job-1", title }]);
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

  it("uses an earlier job that asked for the same, and starts one all the same when asked for a fresh run", async () => {
    const earlier = { id: "job-0", dataset: "smoke", state: "completed" } as Job;
    const used = setup({ earlier });

    expect(await used.tool.execute({ dataset: "smoke" }, used.context)).toMatchObject({
      job: earlier,
      about: 'smoke on "Centrum"',
      reused: true,
    });
    expect(used.created).toEqual([]);
    expect(used.startedByTurn).toEqual([]);

    const fresh = setup({ earlier });
    expect(await fresh.tool.execute({ dataset: "smoke", fresh: true }, fresh.context)).toMatchObject({
      job: { id: "job-1" },
    });
    expect(fresh.created).toHaveLength(1);
    expect(fresh.startedByTurn).toEqual([{ id: "job-1", attempt: 1 }]);
  });

  it("goes back to the job an earlier start of the turn left for the same run, even failed and even for a fresh run", async () => {
    const left = await ownJob("failed");
    const again = setup({ earlier: left, startedByTurn: [{ id: "job-0", attempt: 1 }], attempt: 2 });

    const back = await again.tool.execute({ dataset: "smoke", fresh: true }, again.context);
    expect(back).toMatchObject({ job: left, about: 'smoke on "Centrum"' });
    expect(back).not.toHaveProperty("reused");
    expect(again.created).toEqual([]);
    // Asked for in this start now: a second fresh call for the same is a new run.
    expect(again.startedByTurn).toEqual([{ id: "job-0", attempt: 2 }]);
    expect(await again.tool.execute({ dataset: "smoke", fresh: true }, again.context)).toMatchObject({
      job: { id: "job-1" },
    });
    expect(again.created).toHaveLength(1);
  });

  it("starts a new job for a fresh call after the same run in the same start of the turn", async () => {
    const own = await ownJob("running");
    const { tool, context, created } = setup({ earlier: own, startedByTurn: [{ id: "job-0", attempt: 1 }] });

    expect(await tool.execute({ dataset: "smoke", fresh: true }, context)).toMatchObject({ job: { id: "job-1" } });
    expect(created).toHaveLength(1);
    // Without `fresh` it joins the one it started, which is no earlier run of anyone's.
    expect(await tool.execute({ dataset: "smoke" }, context)).toMatchObject({ job: own, reused: false });
  });

  it("refuses a fourth job in one turn, and still uses an earlier one", async () => {
    const three = ["a", "b", "c"].map((id) => ({ id, attempt: 1 }));
    const full = setup({ startedByTurn: three });
    await expect(full.tool.execute({ dataset: "smoke" }, full.context)).rejects.toThrow(
      "One question can start at most 3 runs, and this one already has. It was not started.",
    );
    expect(full.created).toEqual([]);

    const earlier = { id: "job-0", dataset: "smoke", state: "completed" } as Job;
    const reusing = setup({ earlier, startedByTurn: three });
    expect(await reusing.tool.execute({ dataset: "smoke" }, reusing.context)).toMatchObject({ reused: true });
  });

  it("gives the completed job's id and whole manifest, and says when it was an earlier run", async () => {
    const { tool, job } = setup();

    expect(await tool.completed(job, { job, about: "smoke", areaId: centrum.id, reused: true })).toMatchObject({
      output: { result: "job-1", reused: "An earlier run was used; nothing was run now." },
    });
    expect(await tool.completed(job, { job, about: "smoke", areaId: centrum.id })).toEqual({
      output: {
        result: "job-1",
        dataset: "smoke",
        format: "png",
        producedAt: "2026-12-12 11:05, Europe/Stockholm",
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
    expect(tool.input.safeParse({ dataset: "smoke", fresh: true }).success).toBe(true);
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
