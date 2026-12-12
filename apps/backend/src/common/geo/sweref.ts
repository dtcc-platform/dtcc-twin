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

/** The width and height of the box's EPSG:3006 bounds, in metres. */
export function metresAcross(box: Box): { width: number; height: number } {
  const [minX, minY, maxX, maxY] = swerefBounds(box);
  return { width: maxX - minX, height: maxY - minY };
}

/** A square box of `metres` a side on the Swedish grid, around a point given in WGS84 degrees. */
export function boxAround({ longitude, latitude }: { longitude: number; latitude: number }, metres: number): Box {
  const [x = Number.NaN, y = Number.NaN] = sweref.forward([longitude, latitude]);
  const half = metres / 2;
  const corners = [
    [x - half, y - half],
    [x + half, y - half],
    [x + half, y + half],
    [x - half, y + half],
  ].map((corner) => sweref.inverse(corner));
  const longitudes = corners.map(([lon]) => lon ?? Number.NaN);
  const latitudes = corners.map(([, lat]) => lat ?? Number.NaN);
  // Six decimals, about 10 cm: the precision the workspace keeps an area's box in.
  const round = (degrees: number) => Number(degrees.toFixed(6));
  return {
    west: round(Math.min(...longitudes)),
    south: round(Math.min(...latitudes)),
    east: round(Math.max(...longitudes)),
    north: round(Math.max(...latitudes)),
  };
}

/** The size of the box as the model is told it: whole square metres under a hectare, square kilometres from there. */
export function sizeInWords(box: Box): string {
  const squareKm = squareKilometres(box);
  return squareKm < 0.01 ? `${String(Math.round(squareKm * 1_000_000))} m²` : `${squareKm.toFixed(2)} km²`;
}
