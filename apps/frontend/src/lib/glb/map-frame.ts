import { MercatorCoordinate } from "maplibre-gl";
import { sweref } from "@/lib/sweref";

/** A 3D model's origin, `[x, y, z]` in EPSG:3006 metres. */
export type GlbOrigin = [x: number, y: number, z: number];

/** Where a model's stored coordinates start: the origin in Mercator units, and Mercator units per metre there. */
export type MapFrame = { anchor: [x: number, y: number]; scale: number };

export function mapFrameAt(origin: GlbOrigin): MapFrame {
  const anchor = mercatorAt(origin[0], origin[1], 0);
  return { anchor: [anchor.x, anchor.y], scale: anchor.meterInMercatorCoordinateUnits() };
}

// Between points placed exactly, in metres. Smaller is more exact and slower; at 100 the rest are at most about 1 mm off.
const step = 100;

/**
 * Core's vertices `(x, y, z)` around `origin`, y up, as metres east, north and up from `frame`'s anchor. A grid of
 * points is projected exactly and each vertex placed between its nearest four, since projecting them all is slow.
 */
export function toMapFrame(positions: ArrayLike<number>, origin: GlbOrigin, frame: MapFrame): Float32Array {
  const [ox, oy, oz] = origin;
  const [ax, ay] = frame.anchor;
  const at = (i: number) => positions[i] ?? 0;

  let [west, east, south, north] = [Infinity, -Infinity, Infinity, -Infinity];
  for (let i = 0; i < positions.length; i += 3) {
    west = Math.min(west, at(i));
    east = Math.max(east, at(i));
    south = Math.min(south, -at(i + 2));
    north = Math.max(north, -at(i + 2));
  }

  // For each point of the grid: metres east and north of the anchor, and what a metre of height becomes there.
  const columns = Math.floor((east - west) / step) + 2;
  const rows = Math.floor((north - south) / step) + 2;
  const grid = new Float64Array(columns * rows * 3);
  for (let i = 0; i < columns * rows; i++) {
    const mercator = mercatorAt(ox + west + (i % columns) * step, oy + south + Math.floor(i / columns) * step, 1);
    // Mercator's y points south; stored north points north, so the frame stays right-handed.
    grid.set([(mercator.x - ax) / frame.scale, -(mercator.y - ay) / frame.scale, mercator.z / frame.scale], i * 3);
  }

  const stored = new Float32Array(positions.length);
  for (let i = 0; i < positions.length; i += 3) {
    const column = (at(i) - west) / step;
    const row = (-at(i + 2) - south) / step;
    const [right, up] = [column % 1, row % 1];
    const corner = (Math.floor(row) * columns + Math.floor(column)) * 3;
    const between = (axis: number) => {
      const value = (offset: number) => grid[corner + offset + axis] ?? 0;
      const lower = value(0) * (1 - right) + value(3) * right;
      const upper = value(columns * 3) * (1 - right) + value(columns * 3 + 3) * right;
      return lower * (1 - up) + upper * up;
    };
    stored[i] = between(0);
    stored[i + 1] = between(1);
    stored[i + 2] = between(2) * (oz + at(i + 1));
  }
  return stored;
}

function mercatorAt(x: number, y: number, height: number): MercatorCoordinate {
  const [longitude = Number.NaN, latitude = Number.NaN] = sweref.inverse([x, y]);
  return MercatorCoordinate.fromLngLat([longitude, latitude], height);
}

/** The column-major matrix from `frame`'s stored metres back to Mercator units. */
export function frameToMercator(frame: MapFrame): number[] {
  const [ax, ay] = frame.anchor;
  const s = frame.scale;
  return [s, 0, 0, 0, 0, -s, 0, 0, 0, 0, s, 0, ax, ay, 0, 1];
}
