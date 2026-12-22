import {
  AmbientLight,
  DirectionalLight,
  LineBasicMaterial,
  LineSegments,
  MeshBasicMaterial,
  MeshLambertMaterial,
  Points,
  PointsMaterial,
  Scene,
} from "three";
import type { Drawable, GlbModel } from "./glb-model.ts";
import type { MapFrame } from "./map-frame.ts";

/** A layer's own Three.js scene of a model, with its lights. */
export type GlbScene = {
  object: Scene;
  frame: MapFrame;
  setStyle: (color: string, opacity: number) => void;
  dispose: () => void;
};

/** A new scene of `model` with a material of its own, so two layers of one job style apart. */
export function createGlbScene(model: GlbModel): GlbScene {
  const drawable = model.drawable.clone();
  const holeCutoff = drawable.material.alphaTest;
  const colored = drawable.geometry.hasAttribute("color");
  const material = materialFor(drawable, colored);
  drawable.material = material;

  // From the south-east and above: Three's default, (0, 1, 0), is level and due north in this east–north–up frame.
  const sun = new DirectionalLight(0xffffff, 2);
  sun.position.set(1, -1, 2);
  const object = new Scene().add(drawable, new AmbientLight(0xffffff, 0.25), sun);
  // Until its first style, so no frame shows it uncoloured.
  object.visible = false;

  return {
    object,
    frame: model.frame,
    setStyle(color, opacity) {
      object.visible = opacity > 0;
      if (!colored) material.color.set(color);
      material.opacity = opacity;
      // Three compares the cutoff with the alpha after opacity: a fixed one would turn the faded model into a hole.
      material.alphaTest = holeCutoff * opacity;
      const transparent = opacity < 1;
      if (material.transparent !== transparent) {
        material.transparent = transparent;
        // Opaque shaders fix alpha at 1, so crossing 1 needs a new program.
        material.needsUpdate = true;
      }
    },
    dispose() {
      // Another layer of the job may share the geometry; Three sends it to the graphics card again on its next frame.
      drawable.geometry.dispose();
      material.dispose();
    },
  };
}

function materialFor(drawable: Drawable, vertexColors: boolean) {
  if (drawable instanceof Points)
    return new PointsMaterial({ size: 2 * devicePixelRatio, sizeAttenuation: false, vertexColors });
  if (drawable instanceof LineSegments) return new LineBasicMaterial({ vertexColors });
  return vertexColors ? new MeshBasicMaterial({ vertexColors }) : new MeshLambertMaterial({ flatShading: true });
}
