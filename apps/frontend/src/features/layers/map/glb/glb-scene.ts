import {
  AmbientLight,
  BufferAttribute,
  BufferGeometry,
  DirectionalLight,
  LineBasicMaterial,
  LineSegments,
  Mesh,
  MeshBasicMaterial,
  MeshLambertMaterial,
  Points,
  PointsMaterial,
  Scene,
} from "three";
import type { GlbModel, GlbPrimitive } from "./glb-model.ts";
import type { MapFrame } from "./map-frame.ts";

/** A layer's own Three.js scene of a model, with its lights. */
export type GlbScene = {
  /** The primitives and their two lights. */
  object: Scene;
  frame: MapFrame;
  /** Also scales each masked primitive's alpha test by the opacity. */
  setStyle(color: string, opacity: number): void;
  /** The geometries and materials; safe to call twice. */
  dispose(): void;
};

type PartMaterial = MeshLambertMaterial | MeshBasicMaterial | LineBasicMaterial | PointsMaterial;

type Part = { geometry: BufferGeometry; material: PartMaterial; tinted: boolean; alphaTest: number };

/** A new scene of `model`, with geometries and materials of its own, so two layers of one job style apart. */
export function createGlbScene(model: GlbModel): GlbScene {
  const object = new Scene();
  const parts = model.primitives.map((primitive): Part => {
    const geometry = geometryOf(primitive);
    const material = materialOf(primitive.kind, primitive.colors !== null);
    material.alphaTest = primitive.alphaTest;
    object.add(drawableOf(primitive.kind, geometry, material));
    return { geometry, material, tinted: primitive.colors === null, alphaTest: primitive.alphaTest };
  });

  // From the south-east and above: Three's default, (0, 1, 0), is level and due north in this east–north–up frame.
  const sun = new DirectionalLight(0xffffff, 2);
  sun.position.set(1, -1, 2);
  object.add(new AmbientLight(0xffffff, 0.25), sun);

  let disposed = false;
  return {
    object,
    frame: model.frame,
    setStyle(color, opacity) {
      object.visible = opacity > 0;
      const transparent = opacity < 1;
      for (const { material, tinted, alphaTest } of parts) {
        if (tinted) material.color.set(color);
        material.opacity = opacity;
        material.alphaTest = alphaTest * opacity;
        material.depthWrite = !transparent;
        if (material.transparent !== transparent) {
          material.transparent = transparent;
          // Opaque shaders fix alpha at 1, so crossing 1 needs a new program.
          material.needsUpdate = true;
        }
      }
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      for (const { geometry, material } of parts) {
        geometry.dispose();
        material.dispose();
      }
    },
  };
}

function geometryOf({ positions, index, colors }: GlbPrimitive): BufferGeometry {
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new BufferAttribute(positions, 3));
  // A bare typed array would leave the index without a count.
  if (index !== null) geometry.setIndex(new BufferAttribute(index, 1));
  if (colors) geometry.setAttribute("color", new BufferAttribute(colors.array, colors.itemSize, colors.normalized));
  return geometry;
}

function materialOf(kind: GlbPrimitive["kind"], vertexColors: boolean): PartMaterial {
  switch (kind) {
    case "triangles":
      return vertexColors ? new MeshBasicMaterial({ vertexColors }) : new MeshLambertMaterial({ flatShading: true });
    case "lines":
      return new LineBasicMaterial({ vertexColors });
    case "points":
      return new PointsMaterial({ size: 1, sizeAttenuation: false, vertexColors });
  }
}

function drawableOf(
  kind: GlbPrimitive["kind"],
  geometry: BufferGeometry,
  material: PartMaterial,
): Mesh | LineSegments | Points {
  switch (kind) {
    case "triangles":
      return new Mesh(geometry, material);
    case "lines":
      return new LineSegments(geometry, material);
    case "points":
      return new Points(geometry, material);
  }
}
