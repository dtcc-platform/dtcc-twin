import proj4 from "proj4";

/** A box in WGS84 degrees, as an area stores it. */
export type Box = { west: number; south: number; east: number; north: number };

/** EPSG:3006 bounds in whole metres, `[minX, minY, maxX, maxY]`: what Datasets take as `bounds`. */
export type SwerefBounds = [number, number, number, number];

// proj4 doesn't know EPSG:3006 by name, so it is spelled out.
const sweref = proj4("EPSG:4326", "+proj=utm +zone=33 +ellps=GRS80 +towgs84=0,0,0,0,0,0,0 +units=m +no_defs");

/**
 * The EPSG:3006 bounds that contain the whole box, as the workspace sends them for a job it starts.
 * The grid is turned against longitude and latitude, so they reach past the box on two sides.
 */
export function swerefBounds({ west, south, east, north }: Box): SwerefBounds {
  const corners = [
    [west, south],
    [east, south],
    [east, north],
    [west, north],
  ].map((corner) => sweref.forward(corner));
  const xs = corners.map(([x]) => x ?? Number.NaN);
  const ys = corners.map(([, y]) => y ?? Number.NaN);
  return [
    Math.floor(Math.min(...xs)),
    Math.floor(Math.min(...ys)),
    Math.ceil(Math.max(...xs)),
    Math.ceil(Math.max(...ys)),
  ];
}

/** The size of the box's EPSG:3006 bounds, which is the size the workspace shows for an area. */
export function squareKilometres(box: Box): number {
  const [minX, minY, maxX, maxY] = swerefBounds(box);
  return ((maxX - minX) * (maxY - minY)) / 1_000_000;
}
