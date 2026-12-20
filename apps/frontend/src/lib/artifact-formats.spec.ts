import { describe, expect, it } from "vitest";
import { artifactFormatLabel, drawsOnMap } from "./artifact-formats.ts";

describe("drawsOnMap", () => {
  it("is true for the formats the map draws, 3D models included", () => {
    expect(drawsOnMap("png")).toBe(true);
    expect(drawsOnMap("geojson")).toBe(true);
    expect(drawsOnMap("glb")).toBe(true);
  });

  it("is false for a format the map doesn't draw, and for none", () => {
    expect(drawsOnMap("tif")).toBe(false);
    expect(drawsOnMap(null)).toBe(false);
  });
});

describe("artifactFormatLabel", () => {
  it("names a GLB as a 3D model", () => {
    expect(artifactFormatLabel("glb")).toBe("3D model (GLB)");
  });
});
