import { MercatorCoordinate } from "maplibre-gl";
import type { BufferGeometry } from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { describe, expect, it } from "vitest";
import { sweref } from "@/lib/sweref";
import { isDrawable, readGlbModel, type Drawable, type GlbModel } from "./glb-model.ts";
import type { GlbOrigin } from "./map-frame.ts";

// Made-up shapes, written by Core's own GLB writer, each with its origin.
const files = {
  /** Two boxes, each a part of its own, without colours. */
  buildings: [320024, 6399882.5, 49],
  /** A 3 × 3 grid coloured by a Field, with no value at its first vertex. */
  "field-with-hole": [320000, 6399900, 33],
} satisfies Record<string, GlbOrigin>;

// Vite hands each file over as a data URL.
const urls = import.meta.glob<string>("./fixtures/*.glb", { query: "?url&inline", import: "default", eager: true });

async function bytesOf(name: keyof typeof files): Promise<ArrayBuffer> {
  return (await fetch(urls[`./fixtures/${name}.glb`] ?? "")).arrayBuffer();
}

async function partsOf(name: keyof typeof files): Promise<Drawable[]> {
  const parts: Drawable[] = [];
  (await new GLTFLoader().parseAsync(await bytesOf(name), "")).scene.traverse((node) => {
    if (isDrawable(node)) parts.push(node);
  });
  return parts;
}

// Every triangle's corners, in drawing order.
function cornersOf(geometry: BufferGeometry): number[][] {
  const position = geometry.getAttribute("position");
  const index = geometry.getIndex();
  return Array.from(index?.array ?? [], (vertex) => {
    return [position.getX(vertex), position.getY(vertex), position.getZ(vertex)];
  });
}

// In metres, between a drawn corner and where Core's own corner belongs: (x, y, z) from the origin, y up, z south.
function metresApart({ frame }: GlbModel, drawn: number[], core: number[], origin: GlbOrigin): number {
  const [east = NaN, north = NaN, up = NaN] = drawn;
  const [x = NaN, y = NaN, z = NaN] = core;
  const [longitude = NaN, latitude = NaN] = sweref.inverse([origin[0] + x, origin[1] - z]);
  const belongs = MercatorCoordinate.fromLngLat([longitude, latitude], origin[2] + y);
  const [anchorX, anchorY] = frame.anchor;
  return (
    Math.hypot(
      anchorX + frame.scale * east - belongs.x,
      anchorY - frame.scale * north - belongs.y,
      frame.scale * up - belongs.z,
    ) / belongs.meterInMercatorCoordinateUnits()
  );
}

describe("readGlbModel", () => {
  it.each(Object.keys(files) as (keyof typeof files)[])(
    "draws every part of Core's %s as one object, each corner where it belongs",
    async (name) => {
      const parts = await partsOf(name);
      const core = parts.flatMap((part) => cornersOf(part.geometry));

      const model = await readGlbModel(await bytesOf(name), files[name]);

      expect(model.drawable.type).toBe(parts[0]?.type);
      const drawn = cornersOf(model.drawable.geometry);
      expect(drawn).toHaveLength(core.length);
      const apart = drawn.map((corner, i) => metresApart(model, corner, core[i] ?? [], files[name]));
      expect(Math.max(...apart)).toBeLessThan(0.05);
    },
  );

  // The vertices already include it: applied too, the model would land thousands of kilometres away.
  it("leaves out the origin that Core repeats on the file's root", async () => {
    const { drawable } = await readGlbModel(await bytesOf("field-with-hole"), files["field-with-hole"]);

    expect(drawable.position.toArray()).toEqual([0, 0, 0]);
  });

  it("keeps a Field's colours and the cutoff for its holes, without the values nothing draws", async () => {
    const [part] = await partsOf("field-with-hole");
    const { drawable } = await readGlbModel(await bytesOf("field-with-hole"), files["field-with-hole"]);

    expect(Object.keys(drawable.geometry.attributes).sort()).toEqual(["color", "position"]);
    const color = drawable.geometry.getAttribute("color");
    expect(Array.from(color.array)).toEqual(Array.from(part?.geometry.getAttribute("color").array ?? []));
    expect(color.normalized).toBe(true);
    expect(drawable.material.alphaTest).toBe(0.5);
  });
});
