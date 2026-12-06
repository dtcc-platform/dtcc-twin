/** The colors a layer can take from the layer colour picker, in its order, and that new layers get in turn. */
export const layerColors = [
  "#523ac0",
  "#4fa5e8",
  "#58c460",
  "#e0b320",
  "#cb1e3f",
  "#dc4c99",
  "#8f9dc2",
  "#77716c",
  "#212937",
] as const;

/** The color for a new layer in an area whose layers have these: the palette's first that none has, so they differ. */
export function nextLayerColor(inUse: string[]): string {
  return (
    layerColors.find((color) => !inUse.includes(color)) ??
    layerColors[inUse.length % layerColors.length] ??
    layerColors[0]
  );
}
