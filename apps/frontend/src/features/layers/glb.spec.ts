import type { JobArtifactMetadata } from "@repo/contracts";
import { QueryClient, skipToken } from "@tanstack/react-query";
import { afterEach, describe, expect, it, vi } from "vitest";
import { api } from "@/api/client/api-client";
import { ApiError } from "@/api/client/api-error";
import { jobQueries } from "@/api/jobs";
import { glbModelQuery, glbPlacement, type GlbOrigin } from "./glb.ts";

const jobId = "0f1e2d3c-4b5a-4968-8776-655443322110";
const origin: GlbOrigin = [319988.5333973891, 6399892.46660261, 50];

// The backend's metadata for Task 1's smoke streamlines, as the e2e test expects it.
const metadata: JobArtifactMetadata = {
  format: "glb",
  boundsWgs84: [11.977091334814629, 57.70419539840082, 11.980483064252066, 57.70601100780466],
  legend: { field: "speed", unit: "m/s", valueRange: [1.1346005354534983, 8.018372918550064], colormap: "viridis" },
  crs: "EPSG:3006",
  origin,
};

afterEach(() => {
  vi.restoreAllMocks();
});

describe("glbPlacement", () => {
  it("places a GLB in EPSG:3006 by its origin", () => {
    expect(glbPlacement(metadata)).toEqual({ origin });
  });

  it("can't draw a file that isn't a GLB", () => {
    expect(glbPlacement({ ...metadata, format: "png", crs: "EPSG:3857", origin: null })).toEqual({
      problem: "No file the map can draw",
    });
  });

  it("can't place a GLB without a CRS or an origin", () => {
    expect(glbPlacement({ ...metadata, crs: null })).toEqual({ problem: "The 3D model doesn't say where it is" });
    expect(glbPlacement({ ...metadata, origin: null })).toEqual({ problem: "The 3D model doesn't say where it is" });
  });

  it("can't place a GLB in another CRS", () => {
    expect(glbPlacement({ ...metadata, crs: "EPSG:3857" })).toEqual({
      problem: "The map can't place a 3D model in EPSG:3857",
    });
  });
});

describe("glbModelQuery's options", () => {
  it("runs nothing without an origin", () => {
    expect(glbModelQuery(jobId, null).queryFn).toBe(skipToken);
  });

  it("is keyed under the bytes, by the origin it places them at", () => {
    expect(glbModelQuery(jobId, origin).queryKey).toEqual([...jobQueries.glb(jobId).queryKey, "model", origin]);
  });

  it("never refetches by itself, and keeps its model", () => {
    expect(glbModelQuery(jobId, origin)).toMatchObject({
      retry: false,
      refetchOnWindowFocus: false,
      refetchOnReconnect: false,
      staleTime: Infinity,
    });
  });

  it("leaves the bytes fresh but uncached once nothing reads them", () => {
    expect(jobQueries.glb(jobId)).toMatchObject({ staleTime: Infinity, gcTime: 0 });
  });
});

// A plain client, so none of Twin's query defaults, such as its retries, play a part.
describe("glbModelQuery's model", () => {
  // Anyone else's job answers 404 on the user's own routes, so a case study's model has to come from the case study's.
  it("downloads a case study's model through the case-study routes", async () => {
    const get = vi.spyOn(api, "get").mockRejectedValueOnce(new ApiError(404, undefined));

    await expect(new QueryClient().query(glbModelQuery(jobId, origin, "case-study"))).rejects.toThrow();
    expect(get).toHaveBeenCalledWith(`/case-studies/jobs/${jobId}/artifact`, expect.anything());
  });

  it("says it couldn't read bytes that aren't a GLB it can read, with the loader's error as the cause", async () => {
    const client = new QueryClient();
    // A GLB header claiming version 1, which Three's loader refuses.
    client.setQueryData(jobQueries.glb(jobId).queryKey, new Uint32Array([0x46546c67, 1, 12]).buffer);

    await expect(client.query(glbModelQuery(jobId, origin))).rejects.toSatisfy(
      (error: unknown) =>
        error instanceof Error &&
        error.message === "The 3D model couldn't be read" &&
        error.cause instanceof Error &&
        error.cause.message === "THREE.GLTFLoader: Legacy binary file detected.",
      "The 3D model couldn't be read, caused by the loader's legacy-file error",
    );
  });

  // A failed chunk download, say after a deploy has removed the old chunks, stands in as a mocked module that throws.
  it("says the 3D viewer couldn't load when its code doesn't download, and imports it again next time", async () => {
    const client = new QueryClient();
    client.setQueryData(jobQueries.glb(jobId).queryKey, new Uint32Array([0x46546c67, 1, 12]).buffer);
    vi.doMock("./map/glb/glb-three.ts", () => {
      throw new TypeError("Failed to fetch dynamically imported module");
    });
    try {
      await expect(client.query(glbModelQuery(jobId, origin))).rejects.toSatisfy(
        (error: unknown) =>
          error instanceof Error &&
          error.message === "The 3D viewer couldn't load. Reload the page" &&
          error.cause !== undefined,
        "The 3D viewer couldn't load, with the import's error as the cause",
      );
    } finally {
      vi.doUnmock("./map/glb/glb-three.ts");
    }

    // The code loads this time, so Three's own loader is what refuses the version 1 header.
    await expect(client.query(glbModelQuery(jobId, origin))).rejects.toSatisfy(
      (error: unknown) =>
        error instanceof Error &&
        error.message === "The 3D model couldn't be read" &&
        error.cause instanceof Error &&
        error.cause.message === "THREE.GLTFLoader: Legacy binary file detected.",
      "The 3D model couldn't be read, caused by the loader's legacy-file error",
    );
  });

  it("passes a failed download's error through, unchanged, after asking for the artifact's bytes", async () => {
    const client = new QueryClient();
    const notFound = new ApiError(404, undefined);
    const get = vi.spyOn(api, "get").mockRejectedValueOnce(notFound);

    await expect(client.query(glbModelQuery(jobId, origin))).rejects.toBe(notFound);
    expect(get).toHaveBeenCalledWith(
      `/jobs/${jobId}/artifact`,
      expect.objectContaining({ responseType: "arraybuffer", signal: expect.any(AbortSignal) as unknown }),
    );
  });
});
