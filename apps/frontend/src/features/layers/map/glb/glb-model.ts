import { LineSegments, Mesh, Points, Vector3, type BufferAttribute } from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import type { GlbOrigin } from "../../glb.ts";
import { mapFrameAt, toMapFrame, type MapFrame } from "./map-frame.ts";

/** One drawable part of a model, in its frame's metres. */
export type GlbPrimitive = {
  /** Its glTF node's name, such as "terrain" or a building's id, or "" when it has none. */
  name: string;
  /** "lines" is glTF LINES: separate segments. */
  kind: "triangles" | "lines" | "points";
  /** East, north and up in metres from the frame's anchor. */
  positions: Float32Array;
  index: BufferAttribute["array"] | null;
  colors: Pick<BufferAttribute, "array" | "itemSize" | "normalized"> | null;
  /** The source's MASK cutoff, 0 when there is none. */
  alphaTest: number;
};

export type GlbModel = { frame: MapFrame; primitives: GlbPrimitive[] };

/** Core's GLB, placed at `origin` (its placement's, in EPSG:3006), with every vertex projected for the map. */
export async function readGlbModel(bytes: ArrayBuffer, origin: GlbOrigin): Promise<GlbModel> {
  const gltf = await new GLTFLoader().parseAsync(bytes, "");
  // gltf.scene is Three's wrapper; Core's root carries the origin, which every converted vertex already includes.
  const root = gltf.scene.children[0];
  if (!root) throw new Error("The GLB has no root node");
  root.position.set(0, 0, 0);
  root.updateMatrixWorld(true);

  const frame = mapFrameAt(origin);
  const primitives: GlbPrimitive[] = [];
  root.traverse((node) => {
    if (!(node instanceof Mesh || node instanceof LineSegments || node instanceof Points)) return;
    const drawable: Mesh | LineSegments | Points = node;
    const g = drawable.geometry;

    const position = g.getAttribute("position");
    const local = new Float64Array(position.count * 3);
    const vertex = new Vector3();
    for (let i = 0; i < position.count; i++) {
      vertex.fromBufferAttribute(position, i).applyMatrix4(drawable.matrixWorld);
      vertex.toArray(local, i * 3);
    }

    const color = g.attributes["color"];
    const material = Array.isArray(drawable.material) ? drawable.material[0] : drawable.material;
    // Core puts a building's id in its extras: an attribute `name` replaces userData.name, and node.name is sanitized.
    const name: unknown = drawable.userData["id"] ?? drawable.userData["name"];
    primitives.push({
      name: typeof name === "string" ? name : "",
      kind: drawable instanceof Mesh ? "triangles" : drawable instanceof LineSegments ? "lines" : "points",
      positions: toMapFrame(local, origin, frame),
      index: g.getIndex()?.array ?? null,
      colors: color ? { array: color.array, itemSize: color.itemSize, normalized: color.normalized } : null,
      alphaTest: material?.alphaTest ?? 0,
    });
  });
  return { frame, primitives };
}
