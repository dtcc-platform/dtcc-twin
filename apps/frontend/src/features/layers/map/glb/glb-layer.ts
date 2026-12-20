import type { CustomLayerInterface } from "maplibre-gl";
import { Camera, Matrix4, WebGLRenderer } from "three";
import type { GlbScene } from "./glb-scene.ts";
import { frameToMercator } from "./map-frame.ts";

/** A model's custom layer, drawn in the map's own WebGL context and depth buffer. */
export type GlbLayer = CustomLayerInterface & {
  /** The renderer, once, at the end of the layer's life; safe to call twice. */
  dispose(): void;
};

/** Owns one renderer for the layer's whole life, across the map's style rebuilds. */
export function createGlbLayer(id: string, scene: GlbScene): GlbLayer {
  const camera = new Camera();
  const toMercator = new Matrix4().fromArray(frameToMercator(scene.frame));
  let renderer: WebGLRenderer | null = null;

  return {
    id,
    type: "custom",
    renderingMode: "3d",
    // trap: a full style rebuild adds the layer again without onRemove, so a new renderer would leak the old one's buffers.
    onAdd(map, gl) {
      if (renderer) return;
      renderer = new WebGLRenderer({ canvas: map.getCanvas(), context: gl });
      // Clearing would wipe what the map has drawn below.
      renderer.autoClear = false;
    },
    render(_gl, { defaultProjectionData }) {
      if (!renderer) return;
      camera.projectionMatrix.fromArray(defaultProjectionData.mainMatrix).multiply(toMercator);
      // MapLibre and Three each cache the GL state they last set.
      renderer.resetState();
      renderer.render(scene.object, camera);
      renderer.resetState();
    },
    dispose() {
      renderer?.dispose();
      renderer = null;
    },
  };
}
