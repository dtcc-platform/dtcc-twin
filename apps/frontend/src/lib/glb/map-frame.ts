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

/**
 * Core's vertices `(x, y, z)` around `origin`, y up, as metres east, north and up from `frame`'s anchor. Each is
 * projected on its own, so the model keeps SWEREF 99 TM's turn from true north and Mercator's change of scale.
 */
export function toMapFrame(positions: ArrayLike<number>, origin: GlbOrigin, frame: MapFrame): Float32Array {
  const [ox, oy, oz] = origin;
  const [ax, ay] = frame.anchor;
  const stored = new Float32Array(positions.length);
  for (let i = 0; i < positions.length; i += 3) {
    const [x, y, z] = [positions[i] ?? 0, positions[i + 1] ?? 0, positions[i + 2] ?? 0];
    const mercator = mercatorAt(ox + x, oy - z, oz + y);
    stored[i] = (mercator.x - ax) / frame.scale;
    // Mercator's y points south; stored north points north, so the frame stays right-handed.
    stored[i + 1] = -(mercator.y - ay) / frame.scale;
    stored[i + 2] = mercator.z / frame.scale;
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
