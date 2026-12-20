import { describe, expect, it } from "vitest";
import { fitBox } from "./fit-box.ts";

const box = { west: 11.97, south: 57.688, east: 11.979, north: 57.692 };

// A map with a greatest zoom, such as a 3D layer's cap, recording the options each fit was given.
function stubMap(maxZoom: number) {
  const fits: { maxZoom?: number }[] = [];
  const map = {
    getMaxZoom: () => maxZoom,
    fitBounds(_bounds: unknown, options?: { maxZoom?: number }) {
      fits.push(options ?? {});
      return map;
    },
  };
  return { map, fits };
}

// If the map lowers the fitted zoom after MapLibre computes the padding offset, the box shifts left, towards the panel.
describe("fitBox", () => {
  it("fits no closer than the map's greatest zoom", () => {
    const { map, fits } = stubMap(15.6);
    fitBox(map, box);
    expect(fits).toEqual([{ maxZoom: 15.6, padding: { top: 100, bottom: 100, left: 380, right: 100 } }]);
  });

  it("fits no closer than zoom 17 under a higher greatest zoom", () => {
    const { map, fits } = stubMap(18.175);
    fitBox(map, box);
    expect(fits.at(-1)?.maxZoom).toBe(17);
  });
});
