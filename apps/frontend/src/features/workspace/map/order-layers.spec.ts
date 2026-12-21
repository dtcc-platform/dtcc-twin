import { describe, expect, it } from "vitest";
import { orderLayers, type MapLayer } from "./order-layers.ts";

const basemap: MapLayer[] = [
  { id: "water", type: "fill" },
  { id: "roads", type: "line" },
  { id: "street-names", type: "symbol" },
  { id: "borders", type: "line" },
];
const areaFill = { id: "areas-fill", type: "fill" };
const areaOutline = { id: "areas-outline", type: "line" };
const drawnFill = { id: "new-area-polygon", type: "fill" };
const drawnOutline = { id: "new-area-polygon-outline", type: "line" };
const drawnCorners = { id: "new-area-point", type: "circle" };
const photo = { id: "layer-photo-image", type: "raster" };
const trees = { id: "layer-trees-points", type: "circle" };
const treeAreas = { id: "layer-trees-areas", type: "fill" };
const buildings = { id: "layer-buildings", type: "custom" };
const terrain = { id: "layer-terrain", type: "custom" };

describe("orderLayers", () => {
  it("stacks the area's fill and flat results below the street names, and 3D models above them", () => {
    const loaded = [...basemap, buildings, areaFill, areaOutline, trees];

    expect(orderLayers(loaded, ["trees", "buildings"])).toEqual([
      "water",
      "roads",
      "areas-fill",
      "layer-trees-points",
      "street-names",
      "borders",
      "areas-outline",
      "layer-buildings",
    ]);
  });

  it("stacks results as they're listed, later ones above, however they loaded", () => {
    const listed = ["photo", "trees", "terrain", "buildings"];
    const loaded = [...basemap, buildings, treeAreas, trees, terrain, photo];

    const order = orderLayers(loaded, listed);

    expect(order.filter((id) => id.startsWith("layer-"))).toEqual([
      "layer-photo-image",
      "layer-trees-areas",
      "layer-trees-points",
      "layer-terrain",
      "layer-buildings",
    ]);
  });

  it("keeps the outline and corners of a box being drawn above everything, and its fill with the areas'", () => {
    const order = orderLayers([...basemap, drawnFill, drawnOutline, drawnCorners, buildings], ["buildings"]);

    expect(order.indexOf("new-area-polygon")).toBeLessThan(order.indexOf("street-names"));
    expect(order.slice(-2)).toEqual(["new-area-polygon-outline", "new-area-point"]);
  });

  // The map reports each move as a change, on which the layers are put in order again.
  it("leaves layers already in order as they are", () => {
    const layers = [...basemap, buildings, areaFill, areaOutline, trees, drawnFill, drawnCorners];
    const ordered = orderLayers(layers, ["trees", "buildings"]);

    const again = orderLayers(
      ordered.map((id) => layers.find((layer) => layer.id === id) ?? { id, type: "" }),
      ["trees", "buildings"],
    );

    expect(again).toEqual(ordered);
  });

  it("has nothing to order while a style loads", () => {
    expect(orderLayers([], ["buildings"])).toEqual([]);
  });
});
