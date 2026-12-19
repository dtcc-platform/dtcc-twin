import type { JobArtifactMetadata } from "@repo/contracts";
import { MercatorCoordinate } from "maplibre-gl";
import { sweref } from "@/lib/sweref";

type ModelPlacement = NonNullable<JobArtifactMetadata["modelPlacement"]>;

// Far enough apart for the grid's lean to show in double precision, close enough that the map's stretch doesn't.
const step = 100;

/**
 * The column-major matrix that takes a GLB's positions, glTF's y-up metres from its origin, to the map's mercator
 * units: turned from the grid's north to true north and scaled at the origin, and lowered so its lowest point is on
 * the map. Null for a grid other than SWEREF 99 TM.
 */
export function modelMatrix({ crs, origin, bounds }: ModelPlacement): number[] | null {
  if (crs !== "EPSG:3006") return null;
  const [x, y, z] = origin;
  const mercatorAt = (east: number, north: number) => {
    const [lng, lat] = sweref.inverse([east, north]);
    return MercatorCoordinate.fromLngLat([lng, lat]);
  };

  const at = mercatorAt(x, y);
  const east = mercatorAt(x + step, y);
  const north = mercatorAt(x, y + step);
  const [eastX, eastY] = [(east.x - at.x) / step, (east.y - at.y) / step];
  const [northX, northY] = [(north.x - at.x) / step, (north.y - at.y) / step];
  const up = at.meterInMercatorCoordinateUnits();
  const lowest = bounds[2];

  // glTF's axes are east, up and minus north.
  // prettier-ignore
  return [
    eastX, eastY, 0, 0,
    0, 0, up, 0,
    -northX, -northY, 0, 0,
    at.x, at.y, (z - lowest) * up, 1,
  ];
}
