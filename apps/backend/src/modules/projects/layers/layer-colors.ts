export const layerColors = ["#e11d48", "#2563eb", "#16a34a", "#9333ea", "#ea580c", "#0891b2"] as const;

/** The color for a new layer in an area whose layers have these: the palette's first that none has, so they differ. */
export function nextLayerColor(inUse: string[]): string {
  return (
    layerColors.find((color) => !inUse.includes(color)) ??
    layerColors[inUse.length % layerColors.length] ??
    layerColors[0]
  );
}
