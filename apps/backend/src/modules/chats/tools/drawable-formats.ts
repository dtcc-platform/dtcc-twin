/** The formats the map draws, in the order a run prefers them: an image for a raster, shapes for the rest. */
export const drawableFormats = ["png", "geojson"];

export function drawsOnMap(format: string | null): boolean {
  return format !== null && drawableFormats.includes(format);
}
