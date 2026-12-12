import type { Layer } from "@repo/contracts";
import { useQueries, useQuery } from "@tanstack/react-query";
import { layerQueries } from "@/api/layers";
import { useOpenArea } from "@/features/workspace/use-open-area";

/** An area's layers, in the order they were added: the backend's largest page. */
export function areaLayers(areaId: string) {
  return layerQueries.list(areaId, { limit: 100 });
}

/** The open area's layers. */
export function useOpenLayers(): Layer[] {
  const { area } = useOpenArea();
  const layers = useQuery({ ...areaLayers(area?.id ?? ""), enabled: area !== undefined });
  return area ? (layers.data?.items ?? []) : [];
}

/** The layers the map draws: the shown layers of every shown area of the open version. */
export function useShownLayers(): Layer[] {
  const { areas } = useOpenArea();
  // One query per area, each the same one its Layers list uses, so a change there reaches the map.
  return useQueries({
    queries: areas.filter((area) => area.visible).map((area) => areaLayers(area.id)),
    combine: (results) => results.flatMap((result) => result.data?.items ?? []).filter((layer) => layer.visible),
  });
}
