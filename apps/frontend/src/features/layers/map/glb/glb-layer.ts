import type { CustomLayerInterface, Map as MapLibreMap } from "maplibre-gl";
import { Camera, Matrix4, WebGLRenderer } from "three";
import type { GlbScene } from "./glb-scene.ts";
import { frameToMercator } from "./map-frame.ts";

const renderers = new WeakMap<MapLibreMap, WebGLRenderer>();

/** The map's one Three.js renderer, which its 3D layers share and which goes away with it. */
function rendererOf(map: MapLibreMap, gl: WebGL2RenderingContext): WebGLRenderer {
  let renderer = renderers.get(map);
  if (!renderer) {
    renderer = new WebGLRenderer({ canvas: map.getCanvas(), context: gl });
    // Clearing would wipe what the map has drawn below.
    renderer.autoClear = false;
    renderers.set(map, renderer);
  }
  return renderer;
}

/** A model's custom layer, drawn in the map's own WebGL context and depth buffer. */
export function createGlbLayer(id: string, scene: GlbScene): CustomLayerInterface {
  const camera = new Camera();
  const toMercator = new Matrix4().fromArray(frameToMercator(scene.frame));
  let renderer: WebGLRenderer | null = null;

  // trap: react-map-gl hands the map a copy of this object, so its methods must not use `this`.
  return {
    id,
    type: "custom",
    renderingMode: "3d",
    onAdd(map, gl) {
      renderer = rendererOf(map, gl);
    },
    render(_gl, { defaultProjectionData }) {
      if (!renderer) return;
      camera.projectionMatrix.fromArray(defaultProjectionData.mainMatrix).multiply(toMercator);
      // MapLibre has changed the WebGL state that Three remembers.
      renderer.resetState();
      renderer.render(scene.object, camera);
    },
  };
}
