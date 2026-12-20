import { describe, expect, it } from "vitest";
import { glbLegendReady, glbLoading, glbProblem } from "./glb-status.ts";

const placed = { origin: [319988.5, 6399892.5, 50] as [number, number, number] };
const unplaced = { problem: "The 3D model doesn't say where it is" };

describe("glbProblem", () => {
  it("gives the metadata request's error first", () => {
    expect(
      glbProblem({
        metadataError: new Error("Not found"),
        placement: unplaced,
        modelError: new Error("Network Error"),
      }),
    ).toBe("Not found");
  });

  it("gives why the model can't be placed next", () => {
    expect(glbProblem({ metadataError: null, placement: unplaced, modelError: new Error("Not found") })).toBe(
      "The 3D model doesn't say where it is",
    );
  });

  it("gives the model's error last", () => {
    expect(glbProblem({ metadataError: null, placement: placed, modelError: new Error("Network Error") })).toBe(
      "Network Error",
    );
  });

  it("gives nothing when all is well, or while the metadata loads", () => {
    expect(glbProblem({ metadataError: null, placement: placed, modelError: null })).toBeUndefined();
    expect(glbProblem({ metadataError: null, placement: undefined, modelError: null })).toBeUndefined();
  });
});

describe("glbLoading", () => {
  // From the job's completion: the metadata, the download, the lazy 3D code and the conversion.
  it("spins for a shown layer until its model is ready", () => {
    expect(glbLoading({ shown: true, problem: undefined, modelReady: false })).toBe(true);
  });

  it("stops once the model is ready", () => {
    expect(glbLoading({ shown: true, problem: undefined, modelReady: true })).toBe(false);
  });

  it("doesn't spin for a layer the map doesn't show", () => {
    expect(glbLoading({ shown: false, problem: undefined, modelReady: false })).toBe(false);
  });

  it("doesn't spin once something stops the layer showing", () => {
    expect(glbLoading({ shown: true, problem: "Network Error", modelReady: false })).toBe(false);
  });
});

describe("glbLegendReady", () => {
  const smoke = {
    legend: { field: "speed", unit: "m/s", valueRange: [0, 4] as [number, number], colormap: "viridis" },
  };

  it("shows the legend once the metadata has one", () => {
    expect(glbLegendReady({ metadata: smoke, metadataError: null })).toBe(true);
  });

  it("shows none while the metadata loads, or for a model in its own colors", () => {
    expect(glbLegendReady({ metadata: undefined, metadataError: null })).toBe(false);
    expect(glbLegendReady({ metadata: { legend: null }, metadataError: null })).toBe(false);
  });

  // A failed refetch keeps the metadata it loaded before; the row already shows the error, so the legend mustn't too.
  it("shows none once a later request for the metadata fails", () => {
    expect(glbLegendReady({ metadata: smoke, metadataError: new Error("Network Error") })).toBe(false);
  });
});
