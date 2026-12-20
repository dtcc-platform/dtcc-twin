import { MercatorCoordinate } from "maplibre-gl";
import { describe, expect, it } from "vitest";
import { sweref } from "@/lib/sweref";
import type { GlbOrigin } from "../../glb.ts";
import { readGlbModel, type GlbModel, type GlbPrimitive } from "./glb-model.ts";

type Data = { array: Float32Array | Uint32Array | Uint8Array; type: "SCALAR" | "VEC3" | "VEC4"; normalized?: true };

// Packs a GLB as Core writes one: a JSON chunk, then a BIN chunk with each accessor in a buffer view of its own.
// Indices are UNSIGNED_INT and colours normalized UNSIGNED_BYTE RGBA, the only encodings Core writes.
function glbOf(gltf: Record<string, unknown>, data: Data[]): ArrayBuffer {
  const bufferViews: { buffer: 0; byteOffset: number; byteLength: number }[] = [];
  let binLength = 0;
  for (const { array } of data) {
    bufferViews.push({ buffer: 0, byteOffset: binLength, byteLength: array.byteLength });
    binLength += Math.ceil(array.byteLength / 4) * 4;
  }
  const bin = new Uint8Array(binLength);
  data.forEach(({ array }, index) => {
    bin.set(new Uint8Array(array.buffer, array.byteOffset, array.byteLength), bufferViews[index]?.byteOffset);
  });
  const accessors = data.map(({ array, type, normalized }, index) => {
    const size = { SCALAR: 1, VEC3: 3, VEC4: 4 }[type];
    const componentType = array instanceof Float32Array ? 5126 : array instanceof Uint32Array ? 5125 : 5121;
    const accessor = { bufferView: index, componentType, count: array.length / size, type, normalized };
    if (type !== "VEC3") return accessor;
    // Only positions are VEC3 here, and glTF requires their bounds.
    const axis = (offset: number): number[] => Array.from(array).filter((_, i) => i % 3 === offset);
    const min = [0, 1, 2].map((offset) => Math.min(...axis(offset)));
    const max = [0, 1, 2].map((offset) => Math.max(...axis(offset)));
    return { ...accessor, min, max };
  });
  const json = {
    asset: { version: "2.0" },
    scene: 0,
    scenes: [{ nodes: [0] }],
    ...gltf,
    buffers: [{ byteLength: binLength }],
    bufferViews,
    accessors,
  };
  return glbFile(new TextEncoder().encode(JSON.stringify(json)), bin);
}

// Each file is its own ArrayBuffer, as GLTFLoader takes it, never a pooled Node Buffer's.
function glbFile(json: Uint8Array, bin: Uint8Array): ArrayBuffer {
  const jsonLength = Math.ceil(json.length / 4) * 4;
  const total = 12 + 8 + jsonLength + 8 + bin.length;
  const file = new ArrayBuffer(total);
  const view = new DataView(file);
  const bytes = new Uint8Array(file);
  view.setUint32(0, 0x46546c67, true); // "glTF"
  view.setUint32(4, 2, true);
  view.setUint32(8, total, true);
  view.setUint32(12, jsonLength, true);
  view.setUint32(16, 0x4e4f534a, true); // "JSON"
  bytes.set(json, 20);
  bytes.fill(0x20, 20 + json.length, 20 + jsonLength);
  view.setUint32(20 + jsonLength, bin.length, true);
  view.setUint32(24 + jsonLength, 0x004e4942, true); // "BIN"
  bytes.set(bin, 28 + jsonLength);
  return file;
}

// Task 1's city origin. Core puts [Ox, Oz, −Oy] on the GLB's root node, and its vertices are relative to the root.
const origin: GlbOrigin = [319686, 6398167, 61.83380342133294];
const rootTranslation = [origin[0], origin[2], -origin[1]];

// Core's y-up coordinates, relative to each primitive's node; x, y and z distinct and nonzero.
const terrain = [-50, -5, 40, 60, -3, 45, 55, 2, -48, -45, 1, -52];
const terrainIndex = [0, 1, 2, 0, 2, 3];
const buildingsOffset = [1.5, 0.25, -2];
const buildings = [10, 8, 12, 20, 9, -14, -15, 11, 16, 12, 18, 5];
const buildingsIndex = [0, 1, 2, 1, 3, 2];
const masked = [-30, 4, -20, -25, 6, -10, -35, 5, -15];
const maskedIndex = [0, 1, 2];
const maskedColors = [255, 0, 0, 255, 0, 255, 0, 128, 0, 0, 255, 0];
const lines = [-40, 30, 20, -10, 35, 25, 15, 45, -30, 35, 50, -35];
const linesIndex = [0, 1, 2, 3];
const lineColors = [68, 1, 84, 255, 59, 82, 139, 255, 33, 145, 140, 255, 253, 231, 37, 255];
const points = [7, 3, -9, -11, 13, 17];

const cityFile = glbOf(
  {
    nodes: [
      { translation: rootTranslation, children: [1, 2, 3] },
      { name: "terrain", mesh: 0 },
      { name: "buildings", mesh: 1, translation: buildingsOffset },
      { name: "masked", mesh: 2 },
    ],
    meshes: [
      { primitives: [{ attributes: { POSITION: 0 }, indices: 1, mode: 4 }] },
      { primitives: [{ attributes: { POSITION: 2 }, indices: 3, mode: 4 }] },
      { primitives: [{ attributes: { POSITION: 4, COLOR_0: 6 }, indices: 5, mode: 4, material: 0 }] },
    ],
    materials: [{ alphaMode: "MASK", alphaCutoff: 0.5 }],
  },
  [
    { array: new Float32Array(terrain), type: "VEC3" },
    { array: new Uint32Array(terrainIndex), type: "SCALAR" },
    { array: new Float32Array(buildings), type: "VEC3" },
    { array: new Uint32Array(buildingsIndex), type: "SCALAR" },
    { array: new Float32Array(masked), type: "VEC3" },
    { array: new Uint32Array(maskedIndex), type: "SCALAR" },
    { array: new Uint8Array(maskedColors), type: "VEC4", normalized: true },
  ],
);

// Core's streamlines: one indexed LINES primitive on the root itself, two disjoint segments, coloured by speed.
const streamlinesFile = glbOf(
  {
    nodes: [{ translation: rootTranslation, mesh: 0 }],
    meshes: [{ primitives: [{ attributes: { POSITION: 0, COLOR_0: 2, _SPEED: 3 }, indices: 1, mode: 1 }] }],
  },
  [
    { array: new Float32Array(lines), type: "VEC3" },
    { array: new Uint32Array(linesIndex), type: "SCALAR" },
    { array: new Uint8Array(lineColors), type: "VEC4", normalized: true },
    { array: new Float32Array([1.5, 2.5, 3.5, 8]), type: "SCALAR" },
  ],
);

// Core's point cloud: one POINTS primitive without an index, on the root itself, which has no children.
const pointsFile = glbOf(
  {
    nodes: [{ translation: rootTranslation, mesh: 0 }],
    meshes: [{ primitives: [{ attributes: { POSITION: 0 }, mode: 0 }] }],
  },
  [{ array: new Float32Array(points), type: "VEC3" }],
);

// Core's building node: named by the building's id, with its attributes and id in extras. GLTFLoader copies extras
// over userData, so an attribute `name` replaces the node's name there, and it strips the id's punctuation from
// node.name.
const buildingId = "SE.lm:7/3 #2";
const buildingFile = glbOf(
  {
    nodes: [
      { translation: rootTranslation, children: [1] },
      { name: buildingId, mesh: 0, extras: { id: buildingId, name: "Skansen Kronan" } },
    ],
    meshes: [{ primitives: [{ attributes: { POSITION: 0 }, indices: 1, mode: 4 }] }],
  },
  [
    { array: new Float32Array(buildings), type: "VEC3" },
    { array: new Uint32Array(buildingsIndex), type: "SCALAR" },
  ],
);

function primitiveNamed(model: GlbModel, name: string): GlbPrimitive {
  const found = model.primitives.find((primitive) => primitive.name === name);
  if (!found) throw new Error(`No primitive named "${name}"`);
  return found;
}

// Each stored vertex, back in Mercator through the model's frame, is the grid point projected here on its own: Core's
// (x, y, z) relative to the root is (Ox + x, Oy − z) at the height Oz + y. Errors are in metres at the point.
function expectPositions(model: GlbModel, primitive: GlbPrimitive, local: number[], offset = [0, 0, 0]): void {
  const { anchor, scale } = model.frame;
  expect(primitive.positions).toBeInstanceOf(Float32Array);
  expect(primitive.positions).toHaveLength(local.length);
  for (let i = 0; i < local.length; i += 3) {
    const [x, y, z] = [0, 1, 2].map((axis) => (local[i + axis] ?? NaN) + (offset[axis] ?? NaN)) as [
      number,
      number,
      number,
    ];
    const [longitude = NaN, latitude = NaN] = sweref.inverse([origin[0] + x, origin[1] - z]);
    const expected = MercatorCoordinate.fromLngLat([longitude, latitude], origin[2] + y);
    const [east = NaN, north = NaN, up = NaN] = primitive.positions.subarray(i, i + 3);
    const perMetre = expected.meterInMercatorCoordinateUnits();
    const horizontal = Math.hypot(anchor[0] + scale * east - expected.x, anchor[1] - scale * north - expected.y);
    expect(horizontal / perMetre).toBeLessThan(0.05);
    expect(Math.abs(scale * up - expected.z) / perMetre).toBeLessThan(0.01);
  }
}

describe("readGlbModel", () => {
  it("reads a city mesh's parts by their node names, as triangles", async () => {
    const model = await readGlbModel(cityFile, origin);

    expect(model.primitives.map(({ name, kind }) => [name, kind])).toEqual([
      ["terrain", "triangles"],
      ["buildings", "triangles"],
      ["masked", "triangles"],
    ]);
  });

  it("names a building's part by its id, whatever its attributes say", async () => {
    const model = await readGlbModel(buildingFile, origin);

    expect(model.primitives.map(({ name }) => name)).toEqual([buildingId]);
  });

  it("places every vertex at its grid point, with the root's translation taken out once", async () => {
    const model = await readGlbModel(cityFile, origin);

    expect(model.primitives).toHaveLength(3);
    expectPositions(model, primitiveNamed(model, "terrain"), terrain);
    // A transform under the root is applied, not assumed absent.
    expectPositions(model, primitiveNamed(model, "buildings"), buildings, buildingsOffset);
    expectPositions(model, primitiveNamed(model, "masked"), masked);
  });

  it("keeps the files' indices, colours and mask cutoff", async () => {
    const model = await readGlbModel(cityFile, origin);

    const terrainPart = primitiveNamed(model, "terrain");
    expect(terrainPart.index).toBeInstanceOf(Uint32Array);
    expect(Array.from(terrainPart.index ?? [])).toEqual(terrainIndex);
    expect(Array.from(primitiveNamed(model, "buildings").index ?? [])).toEqual(buildingsIndex);
    expect(terrainPart.colors).toBeNull();
    expect(terrainPart.alphaTest).toBe(0);

    const maskedPart = primitiveNamed(model, "masked");
    expect(Array.from(maskedPart.index ?? [])).toEqual(maskedIndex);
    expect(maskedPart.colors?.array).toBeInstanceOf(Uint8Array);
    expect(Array.from(maskedPart.colors?.array ?? [])).toEqual(maskedColors);
    expect(maskedPart.colors?.itemSize).toBe(4);
    expect(maskedPart.colors?.normalized).toBe(true);
    expect(maskedPart.alphaTest).toBe(0.5);
  });

  it("reads streamlines as indexed line segments with their colours", async () => {
    const model = await readGlbModel(streamlinesFile, origin);

    expect(model.primitives).toHaveLength(1);
    const [part] = model.primitives as [GlbPrimitive];
    expect(part.name).toBe("");
    expect(part.kind).toBe("lines");
    expectPositions(model, part, lines);
    expect(part.index).toBeInstanceOf(Uint32Array);
    expect(Array.from(part.index ?? [])).toEqual(linesIndex);
    expect(part.colors?.array).toBeInstanceOf(Uint8Array);
    expect(Array.from(part.colors?.array ?? [])).toEqual(lineColors);
    expect(part.colors?.itemSize).toBe(4);
    expect(part.colors?.normalized).toBe(true);
    expect(part.alphaTest).toBe(0);
  });

  it("reads a point cloud on the root itself, without an index", async () => {
    const model = await readGlbModel(pointsFile, origin);

    expect(model.primitives).toHaveLength(1);
    const [part] = model.primitives as [GlbPrimitive];
    expect(part.name).toBe("");
    expect(part.kind).toBe("points");
    expectPositions(model, part, points);
    expect(part.index).toBeNull();
    expect(part.colors).toBeNull();
    expect(part.alphaTest).toBe(0);
  });
});
