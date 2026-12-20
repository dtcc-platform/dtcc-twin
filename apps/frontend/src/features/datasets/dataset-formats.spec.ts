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
      { format: "png", unavailable: null, preconditions: [] },
      { format: "geojson", unavailable: null, preconditions: [] },
      { format: "tif", unavailable: null, preconditions: [] },
    ]);
  });

  it("lists a 3D model after PNG and GeoJSON, and before formats the map doesn't draw", () => {
    const mesh: Pick<Dataset, "name" | "argsSchema" | "artifactFormats"> = {
      name: "city",
      argsSchema: { properties: { bounds: { type: "array" } } },
      artifactFormats: [
        {
          product: null,
          formats: ["tif", "glb", "geojson", "png"].map((format) => ({ format, requires: {}, preconditions: [] })),
        },
      ],
    };

    expect(formatChoices(mesh, {}).map((choice) => choice.format)).toEqual(["png", "geojson", "glb", "tif"]);
  });

  it("says why a format the chosen parameters rule out isn't available, naming the parameter by its title", () => {
    expect(formatChoices(smoke, { product: "slice", slice_axis: "x" })).toEqual([
      { format: "png", unavailable: "Needs Slice Axis = z", preconditions: [] },
      { format: "geojson", unavailable: null, preconditions: [] },
      { format: "tif", unavailable: "Needs Slice Axis = z", preconditions: [] },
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

    expect(formatChoices(roads, {})).toEqual([{ format: "geojson", unavailable: null, preconditions: [] }]);
  });

  it("carries what each format's result must satisfy, such as a mesh's GeoJSON needing the mesh flat", () => {
    const mesh: Pick<Dataset, "name" | "argsSchema" | "artifactFormats"> = {
      name: "city_surface_mesh",
      argsSchema: { properties: { bounds: { type: "array" } } },
      artifactFormats: [
        {
          product: null,
          formats: [
            { format: "geojson", requires: {}, preconditions: ["flat_in_exported_frame"] },
            { format: "glb", requires: {}, preconditions: [] },
          ],
        },
      ],
    };

    expect(formatChoices(mesh, {})).toEqual([
      { format: "geojson", unavailable: null, preconditions: ["flat_in_exported_frame"] },
      { format: "glb", unavailable: null, preconditions: [] },
    ]);
  });

  // The catalog marks city_flat_mesh's GeoJSON as needing a flat mesh, like the other meshes', though it's built flat.
  it("keeps city_flat_mesh's GeoJSON as the default, unlike city_surface_mesh's", () => {
    const meshFormats: Pick<Dataset, "argsSchema" | "artifactFormats"> = {
      argsSchema: { properties: { bounds: { type: "array" } } },
      artifactFormats: [
        {
          product: null,
          formats: [
            { format: "geojson", requires: {}, preconditions: ["flat_in_exported_frame"] },
            { format: "glb", requires: {}, preconditions: [] },
          ],
        },
      ],
    };

    expect(jobFormat(formatChoices({ ...meshFormats, name: "city_flat_mesh" }, {}), null)).toBe("geojson");
    expect(jobFormat(formatChoices({ ...meshFormats, name: "city_surface_mesh" }, {}), null)).toBe("glb");
  });

  it("offers nothing for a Dataset the engine lists no formats for", () => {
    expect(formatChoices({ ...smoke, artifactFormats: [] }, { product: "slice" })).toEqual([]);
  });
});

describe("jobFormat", () => {
  const choices: FormatChoice[] = [
    { format: "png", unavailable: "Needs Slice Axis = z", preconditions: [] },
    { format: "geojson", unavailable: null, preconditions: [] },
    { format: "tif", unavailable: null, preconditions: [] },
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
    expect(jobFormat([{ format: "png", unavailable: "Needs Slice Axis = z", preconditions: [] }], "png")).toBeNull();
  });

  // A format that isn't a default, such as point_cloud's GLB, can make the job fail where the package alone wouldn't.
  it("sends a format that isn't a default only when it was chosen", () => {
    expect(jobFormat([{ format: "glb", unavailable: null, preconditions: [] }], null)).toBeNull();
    // GeoJSON first, so returning the first map format regardless of the choice fails.
    const meshChoices: FormatChoice[] = [
      { format: "geojson", unavailable: null, preconditions: [] },
      { format: "glb", unavailable: null, preconditions: [] },
    ];
    expect(jobFormat(meshChoices, "glb")).toBe("glb");
  });

  // city_surface_mesh's formats: a mesh built from terrain or buildings is never flat, so its GeoJSON fails once the
  // job has run.
  const cityMesh: FormatChoice[] = [
    { format: "geojson", unavailable: null, preconditions: ["flat_in_exported_frame"] },
    { format: "glb", unavailable: null, preconditions: [] },
  ];

  it("defaults to the 3D model in place of a GeoJSON that needs a flat mesh", () => {
    expect(jobFormat(cityMesh, null)).toBe("glb");
    expect(jobFormat(cityMesh, "png")).toBe("glb");
  });

  it("sends a GeoJSON that needs a flat mesh when it was chosen", () => {
    expect(jobFormat(cityMesh, "geojson")).toBe("geojson");
  });

  it("keeps a GeoJSON default whose result needs no flat mesh, with a 3D model offered too", () => {
    const buildings: FormatChoice[] = [
      { format: "geojson", unavailable: null, preconditions: [] },
      { format: "glb", unavailable: null, preconditions: [] },
    ];
    const streamlines: FormatChoice[] = [
      { format: "geojson", unavailable: null, preconditions: ["crs_resolvable"] },
      { format: "glb", unavailable: null, preconditions: ["crs_resolvable", "projected_metre_crs"] },
    ];
    expect(jobFormat(buildings, null)).toBe("geojson");
    expect(jobFormat(streamlines, null)).toBe("geojson");
  });

  it("is null when the package alone was chosen", () => {
    const mapChoices: FormatChoice[] = [
      { format: "png", unavailable: null, preconditions: [] },
      { format: "geojson", unavailable: null, preconditions: [] },
    ];
    expect(jobFormat(mapChoices, packageOnly)).toBeNull();
  });

  it("is null when no map format is available and the choice is missing or unavailable", () => {
    const tifOnly: FormatChoice[] = [
      { format: "png", unavailable: "Needs Slice Axis = z", preconditions: [] },
      { format: "tif", unavailable: null, preconditions: [] },
    ];
    expect(jobFormat(tifOnly, "png")).toBeNull();
    expect(jobFormat(tifOnly, null)).toBeNull();
  });

  it("picks a map format however the choices are ordered", () => {
    const unsorted: FormatChoice[] = [
      { format: "tif", unavailable: null, preconditions: [] },
      { format: "geojson", unavailable: null, preconditions: [] },
    ];
    expect(jobFormat(unsorted, null)).toBe("geojson");
  });

  it("falls back from a chosen format that's no longer available to a map format", () => {
    const stale: FormatChoice[] = [
      { format: "glb", unavailable: "Needs Product = streamlines", preconditions: [] },
      { format: "tif", unavailable: null, preconditions: [] },
      { format: "geojson", unavailable: null, preconditions: [] },
    ];
    expect(jobFormat(stale, "glb")).toBe("geojson");
  });

  it("defaults terrain_surface_mesh's mesh to the 3D model, and its raster to PNG", () => {
    // terrain_surface_mesh's products, abridged from the catalog; its default product is the mesh.
    const terrain: Pick<Dataset, "name" | "argsSchema" | "artifactFormats"> = {
      name: "terrain_surface_mesh",
      argsSchema: { properties: { bounds: { type: "array" }, product: { default: "mesh", title: "Product" } } },
      artifactFormats: [
        {
          product: "mesh",
          formats: [
            { format: "geojson", requires: {}, preconditions: ["flat_in_exported_frame"] },
            { format: "glb", requires: {}, preconditions: [] },
          ],
        },
        {
          product: "raster",
          formats: [
            { format: "png", requires: {}, preconditions: [] },
            { format: "tif", requires: {}, preconditions: [] },
          ],
        },
      ],
    };

    expect(jobFormat(formatChoices(terrain, {}), null)).toBe("glb");
    // The GLB chosen for the mesh isn't offered for the raster.
    expect(jobFormat(formatChoices(terrain, { product: "raster" }), "glb")).toBe("png");
  });
});
