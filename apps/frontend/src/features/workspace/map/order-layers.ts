export type MapLayer = { id: string; type: string };

/**
 * The ids of `layers` as the map should stack them, lowest first. `results` has the ids of the result layers in their
 * own order, later ones above.
 */
export function orderLayers(layers: MapLayer[], results: string[]): string[] {
  const firstLabel = layers.findIndex(({ type }) => type === "symbol");

  // Base map, area fills, flat results, the base map's labels, area outlines, 3D models, the box being drawn.
  const heightOf = ({ id, type }: MapLayer, index: number): [group: number, result: number] => {
    if (id.startsWith("layer-")) {
      return [type === "custom" ? 5 : 2, results.findIndex((result) => id.startsWith(`layer-${result}`))];
    }
    if (id === "areas-fill" || id === "new-area-polygon") return [1, 0];
    if (id === "areas-outline") return [4, 0];
    if (id.startsWith("new-area-")) return [6, 0];
    return [firstLabel === -1 || index < firstLabel ? 0 : 3, 0];
  };

  return layers
    .map((layer, index) => ({ id: layer.id, height: heightOf(layer, index) }))
    .toSorted((a, b) => a.height[0] - b.height[0] || a.height[1] - b.height[1])
    .map(({ id }) => id);
}
