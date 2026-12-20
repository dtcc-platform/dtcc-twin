import type { CustomLayerInterface, StyleSpecification } from "maplibre-gl";

/** The map methods keepOnMap uses; a MapLibre map fits. */
export type KeepOnMapMap = {
  /** Undefined until a new style has loaded, which MapLibre's own declaration leaves out. */
  getStyle(): StyleSpecification | undefined;
  getLayer(id: string): unknown;
  addLayer(layer: CustomLayerInterface, beforeId?: string): unknown;
  moveLayer(id: string, beforeId?: string): unknown;
  removeLayer(id: string): unknown;
  on(type: "style.load", listener: () => void): unknown;
  off(type: "style.load" | "remove", listener: () => void): unknown;
  once(type: "remove", listener: () => void): unknown;
};

/**
 * Keeps `layer` on the map below its first symbol layer, now and after every new style, until the detach it returns.
 * A full style rebuild drops custom layers without calling their `onRemove`, and a diffed one can leave them out of place.
 */
export function keepOnMap(map: KeepOnMapMap, layer: CustomLayerInterface): () => void {
  const reconcile = () => {
    // Not isStyleLoaded(), which also waits for the tiles.
    const style = map.getStyle();
    if (!style) return;
    const firstSymbol = style.layers.find((styleLayer) => styleLayer.type === "symbol")?.id;
    if (map.getLayer(layer.id)) map.moveLayer(layer.id, firstSymbol);
    else map.addLayer(layer, firstSymbol);
  };

  // trap: leaving the page removes the map, and its layers with it, before React's cleanup detaches.
  let mapRemoved = false;
  const onMapRemove = () => {
    mapRemoved = true;
  };
  // First, so a map that refuses the layer on attach is left with nothing listening.
  reconcile();
  map.once("remove", onMapRemove);
  map.on("style.load", reconcile);

  let detached = false;
  return () => {
    if (detached || mapRemoved) return;
    detached = true;
    map.off("style.load", reconcile);
    map.off("remove", onMapRemove);
    if (map.getLayer(layer.id)) map.removeLayer(layer.id);
  };
}
