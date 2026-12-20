import type { Job, JobState } from "@repo/contracts";
import { describe, expect, it } from "vitest";
import { layerProblem } from "./layer-status.ts";

function job(state: JobState, changes: Partial<Job> = {}): Job {
  return {
    id: "0199a6b4-7c1e-7d2a-9f3b-2c4d5e6f7a8c",
    userId: "0199a6b4-7c1e-7d2a-9f3b-2c4d5e6f7a8b",
    dataset: "roads",
    parameters: {},
    artifactFormat: "geojson",
    state,
    progress: null,
    error: null,
    createdAt: "2026-11-14T10:00:00.000Z",
    updatedAt: "2026-11-14T10:00:00.000Z",
    completedAt: null,
    ...changes,
  };
}

describe("layerProblem", () => {
  it("has none once the job has completed with a file the map draws", () => {
    expect(layerProblem(job("completed"))).toBeUndefined();
  });

  it("has none once the job has completed with a 3D model", () => {
    expect(layerProblem(job("completed", { artifactFormat: "glb" }))).toBeUndefined();
  });

  it("has none while the job is loading, queued or running", () => {
    expect(layerProblem(undefined)).toBeUndefined();
    expect(layerProblem(job("queued"))).toBeUndefined();
    expect(layerProblem(job("running"))).toBeUndefined();
  });

  it("gives the job's error when it failed", () => {
    expect(layerProblem(job("failed", { error: "The job failed (ValueError)" }))).toBe("The job failed (ValueError)");
    expect(layerProblem(job("failed"))).toBe("The job failed");
  });

  it("says a cancelled job has nothing to show", () => {
    expect(layerProblem(job("cancelled"))).toBe("The job was cancelled");
  });

  it("says a completed job without a file the map draws has nothing to show", () => {
    expect(layerProblem(job("completed", { artifactFormat: "tif" }))).toBe("No file the map can draw");
    expect(layerProblem(job("completed", { artifactFormat: null }))).toBe("No file the map can draw");
  });
});
