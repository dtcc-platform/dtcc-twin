import { describe, expect, it } from "vitest";
import { boxAround, metresAcross, squareKilometres, swerefBounds } from "./sweref.js";

// About 2 km by 2 km around central Gothenburg.
const box = { west: 11.95, south: 57.69, east: 11.9836, north: 57.708 };

describe("swerefBounds", () => {
  it("gives whole metres in EPSG:3006 that contain every corner of the box", () => {
    const [minX, minY, maxX, maxY] = swerefBounds(box);

    expect([minX, minY, maxX, maxY].every(Number.isInteger)).toBe(true);
    // Gothenburg lies near x 319,000 and y 6,399,000 on the Swedish grid.
    expect(minX).toBeGreaterThan(317_000);
    expect(maxX).toBeLessThan(323_000);
    expect(minY).toBeGreaterThan(6_396_000);
    expect(maxY).toBeLessThan(6_403_000);
    // The grid is turned against the box, so the bounds are a little wider and taller than the box itself.
    expect(maxX - minX).toBeGreaterThan(2000);
    expect(maxY - minY).toBeGreaterThan(2000);
  });
});

describe("squareKilometres", () => {
  it("is the size of the bounds, as the workspace shows it", () => {
    const [minX, minY, maxX, maxY] = swerefBounds(box);
    expect(squareKilometres(box)).toBe(((maxX - minX) * (maxY - minY)) / 1_000_000);
    expect(squareKilometres(box)).toBeGreaterThan(4);
    expect(squareKilometres(box)).toBeLessThan(5);
  });
});

describe("metresAcross", () => {
  it("is the width and height of the bounds", () => {
    const { width, height } = metresAcross(box);

    expect(width).toBeGreaterThan(2000);
    expect(width).toBeLessThan(2200);
    expect(height).toBeGreaterThan(2000);
    expect(height).toBeLessThan(2200);
  });
});

describe("boxAround", () => {
  it("is a box of that many metres a side with the point in its middle", () => {
    const chalmers = { longitude: 11.9746, latitude: 57.6898 };

    const around = boxAround(chalmers, 250);

    const { width, height } = metresAcross(around);
    // The grid is turned against longitude and latitude, so the bounds of the box are a little over its side.
    expect(width).toBeGreaterThanOrEqual(250);
    expect(width).toBeLessThan(275);
    expect(height).toBeGreaterThanOrEqual(250);
    expect(height).toBeLessThan(275);
    expect((around.west + around.east) / 2).toBeCloseTo(chalmers.longitude, 4);
    expect((around.south + around.north) / 2).toBeCloseTo(chalmers.latitude, 4);
  });
});
