import { describe, expect, it } from "vitest";
import { layerColors, nextLayerColor } from "./layer-colors.js";

describe("nextLayerColor", () => {
  it("goes through the palette as an area gets layers", () => {
    expect(nextLayerColor(0)).toBe(layerColors[0]);
    expect(nextLayerColor(1)).toBe(layerColors[1]);
  });

  it("starts over once the palette runs out", () => {
    expect(nextLayerColor(layerColors.length)).toBe(layerColors[0]);
  });
});
