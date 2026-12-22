import type { Dataset } from "@repo/contracts";
import { describe, expect, it } from "vitest";
import { formatChoices, jobFormat, packageOnly, type FormatChoice } from "./dataset-formats.ts";

// smoke's products and formats, abridged from the catalog.
const smoke: Pick<Dataset, "name" | "argsSchema" | "artifactFormats"> = {
  name: "smoke",
  argsSchema: {
    properties: {
      bounds: { type: "array" },
      product: { default: "field", enum: ["field", "slice"], title: "Product", type: "string" },
      slice_axis: { default: "z", enum: ["x", "y", "z"], title: "Slice Axis", type: "string" },
    },
  },
  artifactFormats: [
    { product: "field", formats: [] },
    {
      product: "slice",
      formats: [
        { format: "geojson", requires: {}, preconditions: [] },
        { format: "png", requires: { slice_axis: "z" }, preconditions: [] },
        { format: "tif", requires: { slice_axis: "z" }, preconditions: [] },
      ],
    },
  ],
};

describe("formatChoices", () => {
  it("offers nothing for a product without formats, such as the default one", () => {
    expect(formatChoices(smoke, {})).toEqual([]);
  });

  it("offers the chosen product's formats, those the map draws first, PNG before GeoJSON", () => {
    expect(formatChoices(smoke, { product: "slice" })).toEqual([
      { format: "png", unavailable: null },
      { format: "geojson", unavailable: null },
      { format: "tif", unavailable: null },
    ]);
  });

  it("says why a format the chosen parameters rule out isn't available, naming the parameter by its title", () => {
    expect(formatChoices(smoke, { product: "slice", slice_axis: "x" })).toEqual([
      { format: "png", unavailable: "Needs Slice Axis = z" },
      { format: "geojson", unavailable: null },
      { format: "tif", unavailable: "Needs Slice Axis = z" },
    ]);
  });

  // The job's parameters leave out values at their default, so a missing one is its default.
  it("reads a parameter left out of the job as its default", () => {
    const argsSchema = { properties: { product: { default: "slice" }, slice_axis: { default: "z" } } };

    const choices = formatChoices({ ...smoke, argsSchema }, {});

    expect(choices.map((choice) => choice.unavailable)).toEqual([null, null, null]);
  });

  it("finds the formats of a Dataset with one product, listed under a null product", () => {
    const roads: Pick<Dataset, "name" | "argsSchema" | "artifactFormats"> = {
      name: "roads",
      argsSchema: { properties: { bounds: { type: "array" } } },
      artifactFormats: [{ product: null, formats: [{ format: "geojson", requires: {}, preconditions: [] }] }],
    };

    expect(formatChoices(roads, {})).toEqual([{ format: "geojson", unavailable: null }]);
  });

  // The catalog says its GeoJSON needs a flat mesh, which terrain and buildings never are: that job always fails.
  it("lists a GeoJSON that always fails last, except city_flat_mesh's, whose mesh is flat", () => {
    const formatsOf = (name: string) => {
      const artifactFormats = [
        {
          product: null,
          formats: [
            { format: "geojson", requires: {}, preconditions: ["flat_in_exported_frame"] },
            { format: "glb", requires: {}, preconditions: [] },
          ],
        },
      ];
      return formatChoices({ name, argsSchema: {}, artifactFormats }, {}).map((choice) => choice.format);
    };

    expect(formatsOf("city_surface_mesh")).toEqual(["glb", "geojson"]);
    expect(formatsOf("city_flat_mesh")).toEqual(["geojson", "glb"]);
  });

  it("offers nothing for a Dataset the engine lists no formats for", () => {
    expect(formatChoices({ ...smoke, artifactFormats: [] }, { product: "slice" })).toEqual([]);
  });
});

describe("jobFormat", () => {
  const choices: FormatChoice[] = [
    { format: "png", unavailable: "Needs Slice Axis = z" },
    { format: "geojson", unavailable: null },
    { format: "tif", unavailable: null },
  ];

  it("keeps the chosen format while it's available", () => {
    expect(jobFormat(choices, "tif")).toBe("tif");
  });

  it("falls back to the first available map format when the chosen one isn't, or none was chosen", () => {
    expect(jobFormat(choices, "png")).toBe("geojson");
    expect(jobFormat(choices, null)).toBe("geojson");
  });

  it("is null when no format is available", () => {
    expect(jobFormat([], null)).toBeNull();
    expect(jobFormat([{ format: "png", unavailable: "Needs Slice Axis = z" }], "png")).toBeNull();
  });

  it("sends a format the map can't draw only when it was chosen", () => {
    expect(jobFormat([{ format: "tif", unavailable: null }], null)).toBeNull();
    expect(jobFormat(choices, "tif")).toBe("tif");
  });

  it("falls back to a 3D model when it's the only format the map draws, as for point_cloud", () => {
    expect(jobFormat([{ format: "glb", unavailable: null }], null)).toBe("glb");
  });

  it("is null when the package alone was chosen", () => {
    const mapChoices: FormatChoice[] = [
      { format: "png", unavailable: null },
      { format: "geojson", unavailable: null },
    ];
    expect(jobFormat(mapChoices, packageOnly)).toBeNull();
  });

  it("is null when no map format is available and the choice is missing or unavailable", () => {
    const tifOnly: FormatChoice[] = [
      { format: "png", unavailable: "Needs Slice Axis = z" },
      { format: "tif", unavailable: null },
    ];
    expect(jobFormat(tifOnly, "png")).toBeNull();
    expect(jobFormat(tifOnly, null)).toBeNull();
  });

  it("picks a map format however the choices are ordered", () => {
    const unsorted: FormatChoice[] = [
      { format: "tif", unavailable: null },
      { format: "geojson", unavailable: null },
    ];
    expect(jobFormat(unsorted, null)).toBe("geojson");
  });

  it("falls back from a chosen format that's no longer available to a map format", () => {
    const stale: FormatChoice[] = [
      { format: "glb", unavailable: "Needs Product = streamlines" },
      { format: "tif", unavailable: null },
      { format: "geojson", unavailable: null },
    ];
    expect(jobFormat(stale, "glb")).toBe("geojson");
  });
});
