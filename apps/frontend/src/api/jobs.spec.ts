import type { Job, JobArtifactMetadata, JobState } from "@repo/contracts";
import { QueryClient } from "@tanstack/react-query";
import { afterEach, describe, expect, it, vi } from "vitest";
import buildingsUrl from "@/lib/glb/fixtures/buildings.glb?url&inline";
import { api } from "./client/api-client.ts";
import { ApiError } from "./client/api-error.ts";
import type { Scope } from "./client/scope.ts";
import { isActiveJob, jobPollInterval, jobQueries } from "./jobs.ts";

function job(state: JobState): Job {
  return {
    id: "0199a6b4-7c1e-7d2a-9f3b-2c4d5e6f7a8c",
    dataset: "smoke",
    parameters: {},
    artifactFormat: null,
    state,
    progress: null,
    error: null,
    createdAt: "2026-10-17T10:00:00.000Z",
    updatedAt: "2026-10-17T10:00:00.000Z",
    completedAt: null,
  };
}

describe("isActiveJob", () => {
  it("is true while the job waits or runs", () => {
    expect(isActiveJob(job("queued"))).toBe(true);
    expect(isActiveJob(job("running"))).toBe(true);
  });

  it("is false once the job has finished, however it finished", () => {
    expect(isActiveJob(job("completed"))).toBe(false);
    expect(isActiveJob(job("failed"))).toBe(false);
    expect(isActiveJob(job("cancelled"))).toBe(false);
  });
});

describe("jobPollInterval", () => {
  it("polls while any job is active", () => {
    expect(jobPollInterval([job("completed"), job("running")])).toBe(3000);
    expect(jobPollInterval([job("queued")])).toBe(3000);
  });

  it("stops when every job has finished, or before there are any", () => {
    expect(jobPollInterval([job("completed"), job("failed"), job("cancelled")])).toBe(false);
    expect(jobPollInterval([])).toBe(false);
  });
});

const jobId = "0f1e2d3c-4b5a-4968-8776-655443322110";
const placed: JobArtifactMetadata["modelPlacement"] = { crs: "EPSG:3006", origin: [320024, 6399882.5, 49] };

// Answers the API's two routes for a job's file: what the package says about it, and the file.
function answer(modelPlacement: JobArtifactMetadata["modelPlacement"], file: ArrayBuffer | ApiError) {
  return vi.spyOn(api, "get").mockImplementation((path) => {
    if (path.endsWith("/metadata")) return Promise.resolve({ data: { format: "glb", modelPlacement } });
    return file instanceof ApiError ? Promise.reject(file) : Promise.resolve({ data: file });
  });
}

// A plain client, so none of Twin's query defaults, such as its retries, play a part.
function load(scope?: Scope) {
  return new QueryClient().query(jobQueries.model(jobId, scope));
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe("jobQueries.model", () => {
  it("reads a job's model, placed by its origin", async () => {
    answer(placed, await (await fetch(buildingsUrl)).arrayBuffer());

    const { model } = await load();

    expect(model.drawable.type).toBe("Mesh");
    expect(model.frame.anchor[0]).toBeCloseTo(0.5332, 3);
  });

  // Anyone else's job answers 404 on the user's own routes, so a case study's model has to come from the case study's.
  it("asks the case-study routes for a case study's model", async () => {
    const get = answer(placed, new ApiError(404, undefined));

    await expect(load("case-study")).rejects.toThrow();

    expect(get.mock.calls.map(([path]) => path)).toEqual([
      `/case-studies/jobs/${jobId}/artifact/metadata`,
      `/case-studies/jobs/${jobId}/artifact`,
    ]);
  });

  it("fails without downloading a model the map can't place", async () => {
    for (const modelPlacement of [null, { ...placed, crs: "EPSG:3857" }]) {
      const get = answer(modelPlacement, new ArrayBuffer(0));

      await expect(load()).rejects.toThrow("No file the map can draw");

      expect(get).toHaveBeenCalledTimes(1);
      get.mockRestore();
    }
  });

  it("says when a file can't be read", async () => {
    answer(placed, new TextEncoder().encode("not a GLB").buffer);

    await expect(load()).rejects.toThrow("The 3D model couldn't be read");
  });

  it("passes a failed download's error through", async () => {
    const notFound = new ApiError(404, undefined);
    answer(placed, notFound);

    await expect(load()).rejects.toBe(notFound);
  });
});
