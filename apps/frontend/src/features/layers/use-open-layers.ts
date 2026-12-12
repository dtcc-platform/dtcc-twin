import type { Layer } from "@repo/contracts";
import { useQueries, useQuery } from "@tanstack/react-query";
import type { Scope } from "@/api/client/scope";
import { layerQueries } from "@/api/layers";
import { useOpenArea } from "@/features/workspace/use-open-area";
import { useAccess } from "@/features/workspace/use-open-project";

/** An area's layers, in the order they were added: the backend's largest page. */
function areaLayers(areaId: string, scope: Scope) {
  return layerQueries.list(areaId, { limit: 100 }, scope);
}

/** The open area's layers. */
export function useOpenLayers(): Layer[] {
  const { area } = useOpenArea();
  const { scope } = useAccess();
  const layers = useQuery({ ...areaLayers(area?.id ?? "", scope), enabled: area !== undefined });
  return area ? (layers.data?.items ?? []) : [];
}

/** The layers the map draws: the shown layers of every shown area of the open version. */
export function useShownLayers(): Layer[] {
  const { areas } = useOpenArea();
  const { scope } = useAccess();
  // One query per area, each the same one its Layers list uses, so a change there reaches the map.
  return useQueries({
    queries: areas.filter((area) => area.visible).map((area) => areaLayers(area.id, scope)),
    combine: (results) => results.flatMap((result) => result.data?.items ?? []).filter((layer) => layer.visible),
  });
}
