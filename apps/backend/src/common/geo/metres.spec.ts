import { describe, expect, it } from "vitest";
import { areaSize, areaSquareKilometres, boxAround, metresAcross, squareKilometresOnGround } from "./metres.js";
import { swerefBounds } from "./sweref.js";

// About 2 km by 2 km around central Gothenburg, and about 2 km by 2 km in Singapore, near the equator.
const gothenburg = { west: 11.95, south: 57.69, east: 11.9836, north: 57.708 };
const singapore = { west: 103.84, south: 1.28, east: 103.858, north: 1.298 };
// About 2 km by 2 km each: the Swedish grid gives them a size too, two to four times what they are.
const tokyo = { west: 139.75, south: 35.67, east: 139.77, north: 35.69 };
const santiago = { west: -70.66, south: -33.45, east: -70.64, north: -33.43 };

function shownByTheWorkspace(box: typeof gothenburg): number {
  const [minX, minY, maxX, maxY] = swerefBounds(box);
  return ((maxX - minX) * (maxY - minY)) / 1_000_000;
}

describe("metresAcross", () => {
  it("is the box's width and height on the ground, at any latitude", () => {
    for (const box of [gothenburg, singapore]) {
      const { width, height } = metresAcross(box);
      expect(width).toBeGreaterThan(1950);
      expect(width).toBeLessThan(2050);
      expect(height).toBeGreaterThan(1950);
      expect(height).toBeLessThan(2050);
    }
  });
});

describe("squareKilometresOnGround", () => {
  it("is the box's size on the ground, at any latitude", () => {
    for (const box of [gothenburg, singapore, tokyo, santiago]) {
      expect(squareKilometresOnGround(box)).toBeGreaterThan(3.7);
      expect(squareKilometresOnGround(box)).toBeLessThan(4.2);
    }
  });

  it("is a number for any box of degrees, however far from Sweden and however large", () => {
    // Two degrees a side on the equator: about 222 km a side.
    const size = squareKilometresOnGround({ west: 104, south: -1, east: 106, north: 1 });
    expect(size).toBeGreaterThan(49_000);
    expect(size).toBeLessThan(50_000);
  });
});

describe("areaSquareKilometres", () => {
  it("is the size the workspace shows for an area in Sweden: that of its EPSG:3006 bounds", () => {
    expect(areaSquareKilometres(gothenburg)).toBe(shownByTheWorkspace(gothenburg));
    // The workspace shows this one above its 25 km² limit, though it is under 23 km² on the ground.
    const atTheLimit = { west: 11.9297735, south: 57.6785, east: 12.0102265, north: 57.7215 };
    expect(shownByTheWorkspace(atTheLimit)).toBeGreaterThan(25);
    expect(squareKilometresOnGround(atTheLimit)).toBeLessThan(23);
    expect(areaSquareKilometres(atTheLimit)).toBe(shownByTheWorkspace(atTheLimit));
  });

  it("is the size on the ground outside Sweden, where the Swedish grid gives none or a wrong one", () => {
    for (const box of [singapore, tokyo, santiago]) {
      expect(areaSquareKilometres(box)).toBe(squareKilometresOnGround(box));
    }
  });
});

describe("boxAround", () => {
  it("is a box of that many metres a side with the point in its middle, at any latitude", () => {
    const points = [
      { longitude: 11.9746, latitude: 57.6898 },
      { longitude: 103.8519, latitude: 1.2903 },
      { longitude: -70.6483, latitude: -33.4372 },
      { longitude: 18.9553, latitude: 69.6492 },
    ];
    for (const point of points) {
      const around = boxAround(point, 250);
      const { width, height } = metresAcross(around);
      expect(width).toBeGreaterThan(249);
      expect(width).toBeLessThan(251);
      expect(height).toBeGreaterThan(249);
      expect(height).toBeLessThan(251);
      expect((around.west + around.east) / 2).toBeCloseTo(point.longitude, 5);
      expect((around.south + around.north) / 2).toBeCloseTo(point.latitude, 5);
    }
  });
});

describe("areaSize", () => {
  it("gives whole square metres under a hectare and square kilometres from there", () => {
    expect(areaSize(boxAround({ longitude: 103.8519, latitude: 1.2903 }, 50))).toMatch(/^2[45]\d\d m²$/);
    expect(areaSize(singapore)).toMatch(/^[34]\.\d\d km²$/);
    expect(areaSize(gothenburg)).toBe(`${shownByTheWorkspace(gothenburg).toFixed(2)} km²`);
  });
});
