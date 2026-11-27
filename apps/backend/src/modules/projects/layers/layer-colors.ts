export const layerColors = ["#e11d48", "#2563eb", "#16a34a", "#9333ea", "#ea580c", "#0891b2"] as const;

/** The color for a new layer in an area that has this many, so an area's layers start out different. */
export function nextLayerColor(layersInArea: number): string {
  return layerColors[layersInArea % layerColors.length] ?? layerColors[0];
}
