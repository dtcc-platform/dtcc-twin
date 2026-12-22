import type { createGlbLayer } from "./glb-layer.ts";
import type { GlbModel } from "./glb-model.ts";

// The app's one entry to Three.js, imported lazily: a 3D layer's model loads with the code that draws it.
export { createGlbLayer } from "./glb-layer.ts";
export { readGlbModel } from "./glb-model.ts";

/** A model placed on the map, with the code that draws it. */
export type GlbDrawing = { model: GlbModel; createLayer: typeof createGlbLayer };
