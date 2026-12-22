import { MercatorCoordinate } from "maplibre-gl";
import { describe, expect, it, vi } from "vitest";
import { sweref } from "@/lib/sweref";
import { frameToMercator, mapFrameAt, toMapFrame, type GlbOrigin, type MapFrame } from "./map-frame.ts";

type Vertex = [x: number, y: number, z: number];

// Core writes a GLB's vertices relative to its origin with y up: (x, y, z) is the grid point (Ox + x, Oy − z), at the
// height Oz + y. The expected positions are projected here one by one, independently of map-frame.ts.
function expectedMercator(origin: GlbOrigin, [x, y, z]: Vertex): MercatorCoordinate {
  const [longitude = Number.NaN, latitude = Number.NaN] = sweref.inverse([origin[0] + x, origin[1] - z]);
  return MercatorCoordinate.fromLngLat([longitude, latitude], origin[2] + y);
}

// The stored frame is metres east, north and up from the anchor, scaled by the frame's Mercator units per metre.
function mercatorOf(frame: MapFrame, [east, north, up]: Vertex): Vertex {
  return [frame.anchor[0] + frame.scale * east, frame.anchor[1] - frame.scale * north, frame.scale * up];
}

// In metres at the point itself, not at the anchor or the equator.
function errorsOf(actual: Vertex, expected: MercatorCoordinate): { horizontal: number; vertical: number } {
  const perMetre = expected.meterInMercatorCoordinateUnits();
  return {
    horizontal: Math.hypot(actual[0] - expected.x, actual[1] - expected.y) / perMetre,
    vertical: Math.abs(actual[2] - expected.z) / perMetre,
  };
}

function vertexAt(positions: ArrayLike<number>, index: number): Vertex {
  return [positions[3 * index] ?? NaN, positions[3 * index + 1] ?? NaN, positions[3 * index + 2] ?? NaN];
}

function applyMatrix(matrix: number[], [east, north, up]: Vertex): Vertex {
  const m = (index: number): number => matrix[index] ?? NaN;
  return [
    m(0) * east + m(4) * north + m(8) * up + m(12),
    m(1) * east + m(5) * north + m(9) * up + m(13),
    m(2) * east + m(6) * north + m(10) * up + m(14),
  ];
}

// Each vertex's x, y and z are distinct and nonzero, so swapped or dropped axes show.
function verticesOf(width: number, depth: number): Vertex[] {
  const fractions: Vertex[] = [
    [0.5, 17.5, -0.49],
    [-0.48, 23.25, -0.5],
    [-0.5, -7.75, 0.47],
    [0.46, 31.5, 0.5],
    [0.17, 4.5, -0.21],
  ];
  return fractions.map(([x, y, z]) => [x * width, y, z * depth]);
}

// Points spread evenly over an area, most of them away from its edges and from any corner placed exactly.
function spreadOver(width: number, depth: number, count: number): Vertex[] {
  return Array.from({ length: count }, (_, i) => [
    (((i * 0.6180339887) % 1) - 0.5) * width,
    (i % 90) + 1,
    ((i + 0.5) / count - 0.5) * depth,
  ]);
}

const chalmers: GlbOrigin = [319686, 6398167, 61.83380342133294];
const areas: { name: string; origin: GlbOrigin; vertices: Vertex[] }[] = [
  { name: "a 626 × 641 m area", origin: chalmers, vertices: verticesOf(626, 641) },
  {
    name: "a 5 × 5 km square",
    origin: chalmers,
    // Its far north-east corner at an absolute height of 100 m: scaling heights at the anchor's latitude, not the
    // vertex's own, is about 6.5 cm off there.
    vertices: [...verticesOf(5000, 5000), [2490, 100 - chalmers[2], -2500]],
  },
  // A synthetic stress case: Twin caps an area's size, not its shape.
  { name: "a 25 × 1 km strip", origin: [320011.5, 6400023.25, 12.5], vertices: verticesOf(25_000, 1000) },
  // Far east, where the national grid leans the most and an estimate is furthest off.
  { name: "a 25 × 1 km strip in Haparanda", origin: [916500, 7318000, 12.5], vertices: spreadOver(25_000, 1000, 2000) },
];

describe("mapFrameAt", () => {
  it("anchors the frame at the origin's Mercator position, with Mercator units per metre there", () => {
    const frame = mapFrameAt(chalmers);

    const [longitude = Number.NaN, latitude = Number.NaN] = sweref.inverse([chalmers[0], chalmers[1]]);
    const expected = MercatorCoordinate.fromLngLat([longitude, latitude]);
    expect(frame.anchor[0]).toBeCloseTo(expected.x, 12);
    expect(frame.anchor[1]).toBeCloseTo(expected.y, 12);
    expect(frame.scale / expected.meterInMercatorCoordinateUnits()).toBeCloseTo(1, 12);
  });
});

describe("toMapFrame", () => {
  for (const { name, origin, vertices } of areas) {
    it(`stores vertices that land on their projected positions, for ${name}`, () => {
      const frame = mapFrameAt(origin);

      const converted = toMapFrame(vertices.flat(), origin, frame);

      expect(converted).toBeInstanceOf(Float32Array);
      expect(converted).toHaveLength(vertices.length * 3);
      vertices.forEach((vertex, index) => {
        const errors = errorsOf(mercatorOf(frame, vertexAt(converted, index)), expectedMercator(origin, vertex));
        expect(errors.horizontal).toBeLessThan(0.01);
        expect(errors.vertical).toBeLessThan(0.01);
      });
    });
  }

  // Projecting a point is slow: a point cloud's 2,000,000 one by one would freeze the page for a second.
  it("projects a few points of an area, however many it has", () => {
    const frame = mapFrameAt(chalmers);
    const inverse = vi.spyOn(sweref, "inverse");

    toMapFrame(spreadOver(300, 300, 10_000).flat(), chalmers, frame);

    expect(inverse.mock.calls.length).toBeLessThan(50);
    inverse.mockRestore();
  });

  it("stores a right-handed frame: east × north is up", () => {
    const frame = mapFrameAt(chalmers);
    // The origin, then 10 m east, north and up of it, in Core's y-up coordinates.
    const converted = toMapFrame([0, 0, 0, 10, 0, 0, 0, 0, -10, 0, 10, 0], chalmers, frame);

    const [base, east, north, up] = [0, 1, 2, 3].map((index) => vertexAt(converted, index)) as [
      Vertex,
      Vertex,
      Vertex,
      Vertex,
    ];
    const minus = (a: Vertex, b: Vertex): Vertex => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
    const [e, n, u] = [minus(east, base), minus(north, base), minus(up, base)];
    const cross: Vertex = [e[1] * n[2] - e[2] * n[1], e[2] * n[0] - e[0] * n[2], e[0] * n[1] - e[1] * n[0]];
    const length = (v: Vertex): number => Math.hypot(...v);
    const alignment = (cross[0] * u[0] + cross[1] * u[1] + cross[2] * u[2]) / (length(cross) * length(u));
    expect(alignment).toBeGreaterThan(0.999);
    expect(e[0]).toBeGreaterThan(9.9);
    expect(n[1]).toBeGreaterThan(9.9);
    expect(u[2]).toBeCloseTo(10, 2);
  });
});

describe("frameToMercator", () => {
  for (const { name, origin, vertices } of areas) {
    it(`takes a stored vertex to its Mercator position, for ${name}`, () => {
      const frame = mapFrameAt(origin);
      const converted = toMapFrame(vertices.flat(), origin, frame);

      const matrix = frameToMercator(frame);

      expect(matrix).toHaveLength(16);
      expect([matrix[3], matrix[7], matrix[11], matrix[15]]).toEqual([0, 0, 0, 1]);
      vertices.forEach((vertex, index) => {
        const errors = errorsOf(applyMatrix(matrix, vertexAt(converted, index)), expectedMercator(origin, vertex));
        expect(errors.horizontal).toBeLessThan(0.01);
        expect(errors.vertical).toBeLessThan(0.01);
      });
    });
  }
});
