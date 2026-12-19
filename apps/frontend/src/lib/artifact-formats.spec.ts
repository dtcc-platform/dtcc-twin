import { describe, expect, it } from "vitest";
import { drawsOnMap } from "./artifact-formats.ts";

describe("drawsOnMap", () => {
  it("draws images, GeoJSON and GLB models", () => {
    expect(["png", "geojson", "glb"].map(drawsOnMap)).toEqual([true, true, true]);
  });

  it("doesn't draw a GeoTIFF, or a job without a file", () => {
    expect([drawsOnMap("tif"), drawsOnMap(null)]).toEqual([false, false]);
  });
});
