import type { CustomLayerInterface, LayerSpecification } from "maplibre-gl";
import { describe, expect, it } from "vitest";
import { keepOnMap, type KeepOnMapMap } from "./keep-on-map.ts";

type StubLayer = LayerSpecification | CustomLayerInterface;

const background: LayerSpecification = { id: "background", type: "background" };
const roads: LayerSpecification = { id: "roads", type: "line", source: "tiles" };
const labels: LayerSpecification = { id: "labels", type: "symbol", source: "tiles" };
const places: LayerSpecification = { id: "places", type: "symbol", source: "tiles" };
const layer: CustomLayerInterface = { id: "layer-1", type: "custom", render: () => undefined };

// A map with a list of layers. While its style isn't ready, getStyle() returns undefined and getLayer finds
// nothing, as on MapLibre's new, unloaded style. It has no tile state: isStyleLoaded() says the tiles still load.
function stubMap(layers: StubLayer[], { ready = true, failAdding = false } = {}) {
  const state = { ready, layers: [...layers], calls: [] as string[] };
  const listeners: { type: string; listener: () => void; once: boolean }[] = [];
  const insert = (added: StubLayer, beforeId?: string) => {
    const before = beforeId === undefined ? -1 : state.layers.findIndex((candidate) => candidate.id === beforeId);
    if (before === -1) state.layers.push(added);
    else state.layers.splice(before, 0, added);
  };
  const find = (id: string) => (state.ready ? state.layers.find((candidate) => candidate.id === id) : undefined);
  const map = {
    isStyleLoaded: () => false,
    getStyle() {
      state.calls.push("getStyle");
      if (!state.ready) return undefined;
      const styleLayers = state.layers.filter(
        (candidate): candidate is LayerSpecification => candidate.type !== "custom",
      );
      return { version: 8 as const, sources: {}, layers: styleLayers };
    },
    getLayer(id: string) {
      state.calls.push("getLayer");
      return find(id);
    },
    addLayer(added: CustomLayerInterface, beforeId?: string) {
      state.calls.push("addLayer");
      if (failAdding) throw new Error("The map refused the layer");
      if (find(added.id)) throw new Error(`Layer ${added.id} already exists`);
      insert(added, beforeId);
    },
    moveLayer(id: string, beforeId?: string) {
      state.calls.push("moveLayer");
      const moved = find(id);
      if (!moved) throw new Error(`No layer ${id} to move`);
      state.layers = state.layers.filter((candidate) => candidate !== moved);
      insert(moved, beforeId);
    },
    removeLayer(id: string) {
      state.calls.push("removeLayer");
      if (!find(id)) throw new Error(`No layer ${id} to remove`);
      state.layers = state.layers.filter((candidate) => candidate.id !== id);
    },
    on(type: string, listener: () => void) {
      state.calls.push("on");
      listeners.push({ type, listener, once: false });
    },
    once(type: string, listener: () => void) {
      state.calls.push("once");
      listeners.push({ type, listener, once: true });
    },
    off(type: string, listener: () => void) {
      state.calls.push("off");
      const index = listeners.findIndex((entry) => entry.type === type && entry.listener === listener);
      if (index !== -1) listeners.splice(index, 1);
    },
  } satisfies KeepOnMapMap & { isStyleLoaded(): boolean };
  const fire = (type: string) => {
    for (const entry of listeners.filter((candidate) => candidate.type === type)) {
      if (entry.once) listeners.splice(listeners.indexOf(entry), 1);
      entry.listener();
    }
  };
  const order = () => state.layers.map((candidate) => candidate.id);
  const listening = (type: string) => listeners.filter((entry) => entry.type === type).length;
  return { map, state, fire, order, listening };
}

describe("keepOnMap, on attach", () => {
  it("adds the layer below the first symbol layer at once, even while tiles still load", () => {
    const { map, order } = stubMap([background, roads, labels, places]);

    keepOnMap(map, layer);

    expect(order()).toEqual(["background", "roads", "layer-1", "labels", "places"]);
  });

  it("adds the layer on top of a style without a symbol layer", () => {
    const { map, order } = stubMap([background, roads]);

    keepOnMap(map, layer);

    expect(order()).toEqual(["background", "roads", "layer-1"]);
  });

  it("adds nothing while the new style hasn't loaded, and adds the layer once it has", () => {
    const { map, state, fire, order } = stubMap([background, roads, labels], { ready: false });

    keepOnMap(map, layer);
    const before = order();
    state.ready = true;
    fire("style.load");

    expect(before).toEqual(["background", "roads", "labels"]);
    expect(order()).toEqual(["background", "roads", "layer-1", "labels"]);
  });
});

describe("keepOnMap, after a new style", () => {
  it("adds the layer again below the new first symbol layer when the new style dropped it", () => {
    const { map, state, fire, order } = stubMap([background, labels]);
    keepOnMap(map, layer);

    state.layers = [roads, places, labels];
    fire("style.load");

    expect(order()).toEqual(["roads", "layer-1", "places", "labels"]);
  });

  it("moves the layer back below the first symbol layer when the new style kept it out of place", () => {
    const { map, state, fire, order } = stubMap([background, labels]);
    keepOnMap(map, layer);

    state.layers = [background, labels, layer, places];
    fire("style.load");

    expect(order()).toEqual(["background", "layer-1", "labels", "places"]);
  });
});

describe("keepOnMap, errors", () => {
  it("lets an error from adding the layer through, and leaves nothing listening", () => {
    const { map, listening } = stubMap([background, labels], { failAdding: true });

    expect(() => keepOnMap(map, layer)).toThrow("The map refused the layer");
    expect(listening("style.load")).toBe(0);
    expect(listening("remove")).toBe(0);
  });
});

describe("keepOnMap's detach", () => {
  it("removes the layer and stops listening", () => {
    const { map, state, fire, order, listening } = stubMap([background, labels]);
    const detach = keepOnMap(map, layer);

    detach();
    state.layers = [background, labels];
    fire("style.load");

    expect(order()).toEqual(["background", "labels"]);
    expect(listening("style.load")).toBe(0);
    expect(listening("remove")).toBe(0);
  });

  it("is safe to run twice", () => {
    const { map, state, order } = stubMap([background, labels]);
    const detach = keepOnMap(map, layer);

    detach();
    expect(() => {
      detach();
    }).not.toThrow();
    expect(order()).toEqual(["background", "labels"]);
    expect(state.calls.filter((call) => call === "removeLayer")).toHaveLength(1);
  });

  it("removes nothing, and throws nothing, while a new style hasn't loaded", () => {
    const { map, state } = stubMap([background, labels]);
    const detach = keepOnMap(map, layer);

    state.ready = false;
    detach();

    expect(state.calls).not.toContain("removeLayer");
  });

  it("removes nothing, and throws nothing, after a rebuilt style dropped the layer", () => {
    const { map, state } = stubMap([background, labels]);
    const detach = keepOnMap(map, layer);

    state.layers = [background, labels];
    detach();

    expect(state.calls).not.toContain("removeLayer");
  });

  it("touches nothing once the map has been removed", () => {
    const { map, state, fire } = stubMap([background, labels]);
    const detach = keepOnMap(map, layer);

    fire("remove");
    const calls = state.calls.length;
    detach();

    expect(state.calls).toHaveLength(calls);
  });
});
