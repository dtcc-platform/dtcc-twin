import type { MapRef } from "react-map-gl/maplibre";
import type { Area } from "@/features/area/area";

// Clear of the Workspace panel on the left.
const padding = { top: 100, bottom: 100, left: 380, right: 100 };

/** The map methods `fitBox` uses; a react-map-gl `MapRef` fits. */
export type FitBoxMap = {
  getMaxZoom(): number;
  fitBounds(
    bounds: [[number, number], [number, number]],
    options: { padding: typeof padding; maxZoom: number },
  ): unknown;
};

/** Moves the map to show the whole box, clear of the Workspace panel. */
export function fitBox(map: FitBoxMap | undefined, { west, south, east, north }: Area): void {
  if (!map) return;
  map.fitBounds(
    [
      [west, south],
      [east, north],
    ],
    // trap: MapLibre fits for this zoom before lowering it to the map's greatest, such as a 3D layer's cap, which would
    // shift the box left, towards the panel.
    { padding, maxZoom: Math.min(17, map.getMaxZoom()) },
  );
}

/** Moves the map to the box only if some of it is outside where `fitBox` would put it. */
export function fitBoxIfOffScreen(map: MapRef | undefined, box: Area): void {
  if (!map) return;
  const { clientWidth: width, clientHeight: height } = map.getContainer();
  const { west, south, east, north } = box;
  // Each corner, since a turned map doesn't keep the box's edges level.
  const corners: [number, number][] = [
    [west, south],
    [east, south],
    [east, north],
    [west, north],
  ];
  const inView = corners.every((corner) => {
    const { x, y } = map.project(corner);
    return x >= padding.left && x <= width - padding.right && y >= padding.top && y <= height - padding.bottom;
  });
  if (!inView) fitBox(map, box);
}
