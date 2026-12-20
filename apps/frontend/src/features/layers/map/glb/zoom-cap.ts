import type { GlbModel } from "./glb-model.ts";

/** The map methods capZoom uses; a MapLibre map fits. */
export type ZoomCapMap = {
  getCanvas(): { clientHeight: number };
  getVerticalFieldOfView(): number;
  getMaxPitch(): number;
  getMinZoom(): number;
  setMaxZoom(zoom: number | null): unknown;
  on(type: "resize", listener: () => void): unknown;
  off(type: "resize", listener: () => void): unknown;
};

/** The map's height in pixels, and its vertical field of view and greatest pitch in degrees. */
export type CapView = { height: number; fieldOfView: number; maxPitch: number };

const defaultMaxZoom = 22;
const worldSizeAtZoom0 = 512;
const clearance = 1.5;

/**
 * The highest zoom at which the camera, tilted as far as the map allows, stays above the map's zero height by 1.5 times
 * a model's highest point: `top` metres, where a metre at the model is `scale` Mercator units.
 */
export function glbMaxZoom({ top, scale }: { top: number; scale: number }, view: CapView): number {
  if (top <= 0) return defaultMaxZoom;
  const radians = Math.PI / 180;
  const cameraDistance = view.height / 2 / Math.tan((view.fieldOfView * radians) / 2);
  const cameraHeight = cameraDistance * Math.cos(view.maxPitch * radians);
  return Math.min(defaultMaxZoom, Math.log2(cameraHeight / (worldSizeAtZoom0 * clearance * top * scale)));
}

type Hold = { top: number; scale: number };
const holdsByMap = new WeakMap<ZoomCapMap, { holds: Set<Hold>; apply: () => void }>();

/**
 * Caps the map's zoom while `model` is shown, until the release it returns; with several shown, the lowest cap holds.
 * MapLibre places its camera as if the ground were at sea level, so closer in a model's faces fill the screen.
 */
export function capZoom(map: ZoomCapMap, model: GlbModel): () => void {
  let shown = holdsByMap.get(map);
  if (!shown) {
    const holds = new Set<Hold>();
    const apply = () => {
      const height = map.getCanvas().clientHeight;
      // trap: a hidden map's canvas has no height, nor a removed one's, which goes before React's cleanups release
      // the caps; a cap from it would pull the zoom out to the map's least.
      if (height === 0) return;
      const view = {
        height,
        fieldOfView: map.getVerticalFieldOfView(),
        maxPitch: map.getMaxPitch(),
      };
      const lowest = Math.min(...[...holds].map((hold) => glbMaxZoom(hold, view)));
      // MapLibre rejects a greatest zoom below the least, which only an absurdly high model reaches.
      map.setMaxZoom(Math.max(map.getMinZoom(), lowest));
    };
    shown = { holds, apply };
    holdsByMap.set(map, shown);
    map.on("resize", apply);
  }
  const { holds, apply } = shown;

  const hold = { top: highestPoint(model), scale: model.frame.scale };
  holds.add(hold);
  apply();
  return () => {
    if (!holds.delete(hold)) return;
    if (holds.size > 0) return apply();
    map.off("resize", apply);
    holdsByMap.delete(map);
    map.setMaxZoom(null);
  };
}

function highestPoint({ primitives }: GlbModel): number {
  let top = -Infinity;
  for (const { positions } of primitives) {
    for (let i = 2; i < positions.length; i += 3) top = Math.max(top, positions[i] ?? -Infinity);
  }
  return top;
}
