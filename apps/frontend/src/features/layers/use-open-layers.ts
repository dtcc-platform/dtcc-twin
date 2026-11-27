import type { Layer } from "@repo/contracts";
import { useQuery } from "@tanstack/react-query";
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
