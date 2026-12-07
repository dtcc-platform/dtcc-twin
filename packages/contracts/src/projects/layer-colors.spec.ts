import { describe, expect, it } from "vitest";
import { layerColors, nextLayerColor } from "./layer-colors.js";

const [first, second, third] = layerColors;

describe("nextLayerColor", () => {
  it("goes through the palette as an area gets layers", () => {
    expect(nextLayerColor([])).toBe(first);
    expect(nextLayerColor([first])).toBe(second);
    expect(nextLayerColor([first, second])).toBe(third);
  });

  it("takes a color back up once the layer that had it is gone", () => {
    expect(nextLayerColor([second, third])).toBe(first);
  });

  it("passes over colors the palette doesn't have", () => {
    expect(nextLayerColor(["#123abc"])).toBe(first);
  });

  it("starts over once every palette color is in use", () => {
    expect(nextLayerColor([...layerColors])).toBe(first);
    expect(nextLayerColor([...layerColors, first])).toBe(second);
  });
});
