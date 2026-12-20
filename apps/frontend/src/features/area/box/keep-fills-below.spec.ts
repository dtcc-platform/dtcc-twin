import { describe, expect, it } from "vitest";
import { keepFillsBelow, type KeepFillsBelowMap } from "./keep-fills-below.ts";

type StubLayer = { id: string; type: string };

const symbol = (id: string): StubLayer => ({ id, type: "symbol" });
const custom = (id: string): StubLayer => ({ id, type: "custom" });
const fill = (id: string): StubLayer => ({ id, type: "fill" });
const line = (id: string): StubLayer => ({ id, type: "line" });

// A map with a list of layers; getLayer gives undefined for an unknown id, as MapLibre declares. styledata is fired
// by hand, as MapLibre fires it after a style changes.
function stubMap(layers: StubLayer[]) {
  const state = { layers: [...layers] };
  const moves: [string, string | undefined][] = [];
  const listeners = new Set<() => void>();
  const map = {
    getLayersOrder: () => state.layers.map((layer) => layer.id),
    getLayer: (id: string) => state.layers.find((layer) => layer.id === id),
    moveLayer(id: string, beforeId?: string) {
      moves.push([id, beforeId]);
      const moved = state.layers.find((layer) => layer.id === id);
      if (!moved) throw new Error(`No layer ${id} to move`);
      state.layers = state.layers.filter((layer) => layer !== moved);
      const before = beforeId === undefined ? -1 : state.layers.findIndex((layer) => layer.id === beforeId);
      if (before === -1) state.layers.push(moved);
      else state.layers.splice(before, 0, moved);
    },
    on: (_type: "styledata", listener: () => void) => listeners.add(listener),
    off: (_type: "styledata", listener: () => void) => listeners.delete(listener),
  } satisfies KeepFillsBelowMap;
  const fire = () => {
    for (const listener of [...listeners]) listener();
  };
  const order = () => state.layers.map((layer) => layer.id);
  return { map, state, moves, fire, order };
}

describe("keepFillsBelow", () => {
  it("moves the areas' fill directly below the first symbol layer at once", () => {
    const { map, order } = stubMap([fill("water"), symbol("labels"), symbol("places"), fill("areas-fill")]);

    keepFillsBelow(map);

    expect(order()).toEqual(["water", "areas-fill", "labels", "places"]);
  });

  it("moves the areas' fill directly below a 3D layer under the labels", () => {
    const { map, order } = stubMap([fill("water"), custom("layer-1"), symbol("labels"), fill("areas-fill")]);

    keepFillsBelow(map);

    expect(order()).toEqual(["water", "areas-fill", "layer-1", "labels"]);
  });

  // Only one of the two fills can end up directly before the target, so the moves are checked, not the order.
  it("moves both the saved areas' fill and the drawing's fill when both are above", () => {
    const { map, moves } = stubMap([custom("layer-1"), symbol("labels"), fill("areas-fill"), fill("new-area-polygon")]);

    keepFillsBelow(map);

    expect(moves).toHaveLength(2);
    expect(moves).toContainEqual(["areas-fill", "layer-1"]);
    expect(moves).toContainEqual(["new-area-polygon", "layer-1"]);
  });

  it("moves nothing when both fills are already below", () => {
    const { map, moves } = stubMap([fill("areas-fill"), fill("new-area-polygon"), custom("layer-1"), symbol("labels")]);

    keepFillsBelow(map);

    expect(moves).toEqual([]);
  });

  it("does nothing without a fill, without a 3D or symbol layer, or on a new style with no layers yet", () => {
    for (const layers of [
      [fill("water"), symbol("labels")],
      [fill("water"), fill("areas-fill"), line("areas-outline")],
      [],
    ]) {
      const { map, moves, fire } = stubMap(layers);

      expect(() => {
        keepFillsBelow(map);
        fire();
      }).not.toThrow();
      expect(moves).toEqual([]);
    }
  });

  it("moves nothing more when the style changes again after its own move", () => {
    const { map, moves, fire } = stubMap([symbol("labels"), fill("areas-fill")]);
    keepFillsBelow(map);

    fire();
    fire();

    expect(moves).toHaveLength(1);
  });

  it("moves the areas' fill again when it's added on top again", () => {
    const { map, state, fire, order } = stubMap([symbol("labels"), fill("areas-fill"), line("areas-outline")]);
    keepFillsBelow(map);

    state.layers = [symbol("labels"), fill("areas-fill"), line("areas-outline")];
    fire();

    expect(order()).toEqual(["areas-fill", "labels", "areas-outline"]);
  });

  it("moves the drawing's fill when the drawing starts later", () => {
    const { map, state, fire, order } = stubMap([fill("areas-fill"), symbol("labels")]);
    keepFillsBelow(map);

    state.layers.push(fill("new-area-polygon"), line("new-area-polygon-outline"));
    fire();

    expect(order()).toEqual(["areas-fill", "new-area-polygon", "labels", "new-area-polygon-outline"]);
  });

  it("never moves the outlines or the drawing's other layers", () => {
    const { map, moves, fire } = stubMap([
      symbol("labels"),
      fill("areas-fill"),
      line("areas-outline"),
      fill("new-area-polygon"),
      line("new-area-polygon-outline"),
      line("new-area-linestring"),
      { id: "new-area-point", type: "circle" },
    ]);

    keepFillsBelow(map);
    fire();

    expect(moves).toHaveLength(2);
    expect(moves).toContainEqual(["areas-fill", "labels"]);
    expect(moves).toContainEqual(["new-area-polygon", "labels"]);
  });

  it("stops listening once detached", () => {
    const { map, state, fire, moves } = stubMap([symbol("labels"), fill("areas-fill")]);
    const detach = keepFillsBelow(map);

    detach();
    state.layers = [symbol("labels"), fill("areas-fill")];
    fire();

    expect(moves).toHaveLength(1);
  });
});
