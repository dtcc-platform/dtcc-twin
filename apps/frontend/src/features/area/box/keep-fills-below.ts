/** The map methods keepFillsBelow uses; a MapLibre map fits. */
export type KeepFillsBelowMap = {
  getLayersOrder(): string[];
  getLayer(id: string): { type: string } | undefined;
  moveLayer(id: string, beforeId?: string): unknown;
  on(type: "styledata", listener: () => void): unknown;
  off(type: "styledata", listener: () => void): unknown;
};

// The saved areas' fill, and Terra Draw's while a box is drawn: each would tint the labels and the 3D layers.
const fills = ["areas-fill", "new-area-polygon"];

/** Keeps the area fills below the first 3D or symbol layer, now and on every style change, until the detach it returns. */
export function keepFillsBelow(map: KeepFillsBelowMap): () => void {
  const keep = () => {
    // Empty while a new style hasn't loaded.
    const order = map.getLayersOrder();
    const target = order.find((id) => {
      const type = map.getLayer(id)?.type;
      return type === "custom" || type === "symbol";
    });
    if (target === undefined) return;
    const targetIndex = order.indexOf(target);
    // Only a fill above the target moves, so a move's own styledata moves nothing more.
    for (const fill of fills) {
      if (order.indexOf(fill) > targetIndex) map.moveLayer(fill, target);
    }
  };

  keep();
  // Not only style.load: after a theme change react-map-gl adds the area layers again later, on top.
  map.on("styledata", keep);
  return () => {
    map.off("styledata", keep);
  };
}
