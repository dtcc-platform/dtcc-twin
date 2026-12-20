import { MercatorCoordinate } from "maplibre-gl";
import { describe, expect, it } from "vitest";
import type { GlbModel } from "./glb-model.ts";
import { capZoom, glbMaxZoom, type CapView } from "./zoom-cap.ts";

// The Chalmers test area: its city model's highest point is a roof 79.8 m above sea level.
const scale = MercatorCoordinate.fromLngLat([11.975, 57.69]).meterInMercatorCoordinateUnits();
// MapLibre's default field of view and greatest pitch, in a map 1130 pixels high.
const view: CapView = { height: 1130, fieldOfView: 36.86989764584402, maxPitch: 60 };

describe("glbMaxZoom", () => {
  // Zooms the camera still sits 1.5 times 79.8 m up at full tilt, worked out by hand for the measured map heights.
  it("keeps the camera 1.5 times the model's highest point above sea level, tilted as far as the map allows", () => {
    expect(glbMaxZoom({ top: 79.8, scale }, view)).toBeCloseTo(18.18, 1);
    expect(glbMaxZoom({ top: 79.8, scale }, { ...view, height: 750 })).toBeCloseTo(17.58, 1);
  });

  it("caps a model twice as high one zoom level lower, and a map twice as high one level higher", () => {
    const cap = glbMaxZoom({ top: 79.8, scale }, view);
    expect(glbMaxZoom({ top: 159.6, scale }, view)).toBeCloseTo(cap - 1, 6);
    expect(glbMaxZoom({ top: 79.8, scale }, { ...view, height: 2260 })).toBeCloseTo(cap + 1, 6);
  });

  it("allows less zoom when the map tilts further", () => {
    expect(glbMaxZoom({ top: 79.8, scale }, { ...view, maxPitch: 75 })).toBeLessThan(
      glbMaxZoom({ top: 79.8, scale }, view),
    );
  });

  // A model barely above the sea, or below it, leaves the map's own limit.
  it("never allows more than MapLibre's default greatest zoom, 22", () => {
    expect(glbMaxZoom({ top: 1, scale }, view)).toBe(22);
    expect(glbMaxZoom({ top: 0, scale }, view)).toBe(22);
    expect(glbMaxZoom({ top: -3, scale }, view)).toBe(22);
  });
});

// A map whose height can change, recording its greatest zoom and its resize listeners. Like MapLibre, it rejects a
// greatest zoom below its least, by default MapLibre's -2.
function stubMap(minZoom = -2) {
  const state = { height: 1130, maxZooms: [] as (number | null)[], listeners: new Set<() => void>() };
  const map = {
    getCanvas: () => ({ clientHeight: state.height }),
    getVerticalFieldOfView: () => view.fieldOfView,
    getMaxPitch: () => view.maxPitch,
    getMinZoom: () => minZoom,
    setMaxZoom(zoom: number | null) {
      if (!((zoom ?? 22) >= minZoom)) throw new Error("maxZoom must be greater than the current minZoom");
      state.maxZooms.push(zoom);
    },
    on(_type: "resize", listener: () => void) {
      state.listeners.add(listener);
    },
    off(_type: "resize", listener: () => void) {
      state.listeners.delete(listener);
    },
  };
  const resize = (height: number) => {
    state.height = height;
    for (const listener of state.listeners) listener();
  };
  return { map, state, resize };
}

// A model whose vertices stand at `ups` metres above sea level. East and north are far larger, so reading the wrong
// coordinate as up would show.
function modelAt(ups: number[]): GlbModel {
  return {
    frame: { anchor: [0.53, 0.31], scale },
    primitives: [
      {
        name: "buildings",
        kind: "triangles",
        positions: new Float32Array(ups.flatMap((up, i) => [500 + i, 900 + i, up])),
        index: null,
        colors: null,
        alphaTest: 0,
      },
    ],
  };
}

describe("capZoom", () => {
  it("caps the map's zoom by a shown model's highest point", () => {
    const { map, state } = stubMap();
    capZoom(map, modelAt([44, 79.8, 61]));
    expect(state.maxZooms.at(-1)).toBeCloseTo(glbMaxZoom({ top: 79.8, scale }, view), 6);
  });

  it("holds the lowest cap while several models are shown, and lifts it as they're hidden", () => {
    const { map, state } = stubMap();
    const releaseCity = capZoom(map, modelAt([44, 79.8]));
    const releaseTower = capZoom(map, modelAt([44, 159.6]));
    expect(state.maxZooms.at(-1)).toBeCloseTo(glbMaxZoom({ top: 159.6, scale }, view), 6);
    releaseTower();
    expect(state.maxZooms.at(-1)).toBeCloseTo(glbMaxZoom({ top: 79.8, scale }, view), 6);
    releaseCity();
    expect(state.maxZooms.at(-1)).toBeNull();
  });

  it("follows the map's height", () => {
    const { map, state, resize } = stubMap();
    capZoom(map, modelAt([79.8]));
    resize(750);
    expect(state.maxZooms.at(-1)).toBeCloseTo(glbMaxZoom({ top: 79.8, scale }, { ...view, height: 750 }), 6);
  });

  // React's StrictMode releases and holds again; a second release mustn't lift another model's cap.
  it("listens to the map only while a model is shown, and ignores a second release", () => {
    const { map, state } = stubMap();
    const releaseCity = capZoom(map, modelAt([79.8]));
    expect(state.listeners.size).toBe(1);
    releaseCity();
    expect(state.listeners.size).toBe(0);
    const releaseTower = capZoom(map, modelAt([159.6]));
    releaseCity();
    expect(state.maxZooms.at(-1)).toBeCloseTo(glbMaxZoom({ top: 159.6, scale }, view), 6);
    releaseTower();
    expect(state.maxZooms.at(-1)).toBeNull();
  });

  // Leaving the page removes the map, canvas and all, before React's cleanups release the models' caps.
  it("leaves the cap alone while the map has no height, as once the page is left", () => {
    const { map, state, resize } = stubMap();
    const releaseCity = capZoom(map, modelAt([79.8]));
    const releaseTower = capZoom(map, modelAt([159.6]));
    const shown = state.maxZooms.at(-1);
    resize(0);
    releaseTower();
    expect(state.maxZooms.at(-1)).toBe(shown);
    releaseCity();
    expect(state.maxZooms.at(-1)).toBeNull();
  });

  it("caps again once a map without height has one", () => {
    const { map, state, resize } = stubMap();
    capZoom(map, modelAt([79.8]));
    resize(0);
    resize(750);
    expect(state.maxZooms.at(-1)).toBeCloseTo(glbMaxZoom({ top: 79.8, scale }, { ...view, height: 750 }), 6);
  });

  // A smoke run's height has no upper bound; about 95,000 km up caps a 1130 px map below its least zoom.
  it("never caps below the map's least zoom, and lifts the cap as usual", () => {
    const { map, state } = stubMap();
    const releaseCity = capZoom(map, modelAt([79.8]));
    const releaseSky = capZoom(map, modelAt([2e8]));
    expect(state.maxZooms.at(-1)).toBe(-2);
    releaseSky();
    expect(state.maxZooms.at(-1)).toBeCloseTo(glbMaxZoom({ top: 79.8, scale }, view), 6);
    releaseCity();
    expect(state.maxZooms.at(-1)).toBeNull();
    expect(state.listeners.size).toBe(0);
  });

  it("caps at the map's own least zoom", () => {
    const { map, state } = stubMap(4);
    capZoom(map, modelAt([2e8]));
    expect(state.maxZooms.at(-1)).toBe(4);
  });
});
