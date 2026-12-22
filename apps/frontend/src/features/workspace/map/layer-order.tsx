import type { Map as MapLibreMap } from "maplibre-gl";
import { useEffect } from "react";
import { useMap } from "react-map-gl/maplibre";
import { useShownLayers } from "@/features/layers/use-open-layers";
import { orderLayers } from "./order-layers.ts";

/** Keeps the map's layers stacked in one order, however and whenever they were added. */
export function LayerOrder() {
  const map = useMap().current?.getMap();
  const shown = useShownLayers();

  // The map's layer order lives outside React.
  useEffect(() => {
    if (!map) return;
    const keep = () => {
      const results = shown.map((layer) => layer.id);
      stack(map, results);
    };
    keep();
    // Not only style.load: after a theme change react-map-gl adds its layers again later, on top.
    map.on("styledata", keep);
    return () => {
      map.off("styledata", keep);
    };
  }, [map, shown]);

  return null;
}

function stack(map: MapLibreMap, results: string[]) {
  const current = map.getLayersOrder();
  const wanted = orderLayers(
    current.map((id) => ({ id, type: map.getLayer(id)?.type ?? "" })),
    results,
  );
  // A move is itself a change of style, so moving layers already in order would never end.
  if (wanted.every((id, i) => id === current[i])) return;
  // From the top, so that the layer each one goes below is already in its place.
  for (const [i, id] of [...wanted.entries()].reverse()) map.moveLayer(id, wanted[i + 1]);
}
