import { swerefBounds, type Box } from "./sweref.js";

// The Earth as a sphere of its mean radius: within half a percent of the ground anywhere, which a size limit and a
// box of a few hundred metres do not notice. No grid is used, so it is as right far from Sweden as in it.
const earthRadiusMetres = 6_371_008.8;
const radians = (degrees: number) => (degrees * Math.PI) / 180;
const metresPerDegree = radians(1) * earthRadiusMetres;
// Where EPSG:3006 is meant to be used: Sweden, as the grid's own definition bounds it.
const swerefExtent = { west: 10.03, south: 54.96, east: 24.17, north: 69.07 };

/** The width and height of the box on the ground, in metres; the width is taken at its middle latitude. */
export function metresAcross({ west, south, east, north }: Box): { width: number; height: number } {
  return {
    width: (east - west) * metresPerDegree * Math.cos(radians((south + north) / 2)),
    height: (north - south) * metresPerDegree,
  };
}

/** The size of the box on the ground. */
export function squareKilometresOnGround({ west, south, east, north }: Box): number {
  const squareMetres =
    earthRadiusMetres ** 2 * radians(east - west) * (Math.sin(radians(north)) - Math.sin(radians(south)));
  return squareMetres / 1_000_000;
}

/**
 * The size of an area. In Sweden it is the size of the box's EPSG:3006 bounds, because that is what the workspace
 * shows for an area and holds to its 25 km² limit; it is up to a tenth more than the ground, the grid being turned
 * against the box. Outside Sweden the grid gives no size or one several times too large, so there it is the ground.
 */
export function areaSquareKilometres(box: Box): number {
  const inSweden =
    box.west >= swerefExtent.west &&
    box.east <= swerefExtent.east &&
    box.south >= swerefExtent.south &&
    box.north <= swerefExtent.north;
  if (inSweden) {
    const [minX, minY, maxX, maxY] = swerefBounds(box);
    const shown = ((maxX - minX) * (maxY - minY)) / 1_000_000;
    if (Number.isFinite(shown) && shown > 0) return shown;
  }
  return squareKilometresOnGround(box);
}

/** A square box of `metres` a side on the ground, around a point given in WGS84 degrees. */
export function boxAround({ longitude, latitude }: { longitude: number; latitude: number }, metres: number): Box {
  const halfHeight = metres / 2 / metresPerDegree;
  const halfWidth = metres / 2 / (metresPerDegree * Math.cos(radians(latitude)));
  // Six decimals, about 10 cm: the precision the workspace keeps an area's box in.
  const round = (degrees: number) => Number(degrees.toFixed(6));
  return {
    west: round(longitude - halfWidth),
    south: round(latitude - halfHeight),
    east: round(longitude + halfWidth),
    north: round(latitude + halfHeight),
  };
}

/** An area's size as the model is told it: whole square metres under a hectare, square kilometres from there. */
export function areaSize(box: Box): string {
  const squareKm = areaSquareKilometres(box);
  return squareKm < 0.01 ? `${String(Math.round(squareKm * 1_000_000))} m²` : `${squareKm.toFixed(2)} km²`;
}
