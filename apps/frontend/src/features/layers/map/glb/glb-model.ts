import { BufferAttribute, LineSegments, Mesh, Points, type BufferGeometry, type Material, type Object3D } from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import type { GlbOrigin } from "../../glb.ts";
import { mapFrameAt, toMapFrame, type MapFrame } from "./map-frame.ts";

export type Drawable =
  Mesh<BufferGeometry, Material> | LineSegments<BufferGeometry, Material> | Points<BufferGeometry, Material>;

export function isDrawable(node: Object3D): node is Drawable {
  return node instanceof Mesh || node instanceof LineSegments || node instanceof Points;
}

/** A GLB as one object, its vertices in `frame`'s metres. */
export type GlbModel = { frame: MapFrame; drawable: Drawable };

/** Core's GLB, placed at `origin` (its placement's, in EPSG:3006), with every vertex projected for the map. */
export async function readGlbModel(bytes: ArrayBuffer, origin: GlbOrigin): Promise<GlbModel> {
  const { scene } = await new GLTFLoader().parseAsync(bytes, "");
  const parts: Drawable[] = [];
  scene.traverse((node) => {
    if (isDrawable(node)) parts.push(node);
  });
  const [drawable] = parts;
  if (!drawable) throw new Error("The GLB has nothing to draw");

  // Core adds values nothing draws, such as a point's intensity, which Three would still send to the graphics card.
  for (const { geometry } of parts) {
    for (const name of Object.keys(geometry.attributes)) {
      if (name !== "position" && name !== "color") geometry.deleteAttribute(name);
    }
  }
  // Core writes each building as a part of its own, and drawing thousands one by one is slow.
  // trap: null when the parts don't match, which Three's types leave out.
  const geometry = mergeGeometries(parts.map((part) => part.geometry)) as BufferGeometry | null;
  if (!geometry) throw new Error("The GLB's parts don't match");

  const frame = mapFrameAt(origin);
  const positions = toMapFrame(geometry.getAttribute("position").array, origin, frame);
  geometry.setAttribute("position", new BufferAttribute(positions, 3));
  drawable.geometry = geometry;
  // Core repeats the origin on the file's root, and the vertices now include it.
  drawable.position.set(0, 0, 0);
  return { frame, drawable };
}
