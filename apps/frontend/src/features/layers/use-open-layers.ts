import type { Layer } from "@repo/contracts";
import { useQuery } from "@tanstack/react-query";
import { layerQueries } from "@/api/layers";
import { useOpenArea } from "@/features/workspace/use-open-area";

/** The open area's layers. */
export function useOpenLayers(): Layer[] {
  const { area } = useOpenArea();
  // In the order they were added: the backend's largest page.
  const layers = useQuery({ ...layerQueries.list(area?.id ?? "", { limit: 100 }), enabled: area !== undefined });
  return area ? (layers.data?.items ?? []) : [];
}
