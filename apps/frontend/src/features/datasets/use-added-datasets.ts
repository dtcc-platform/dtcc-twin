import type { Job } from "@repo/contracts";
import { useQueries, type UseQueryResult } from "@tanstack/react-query";
import { jobQueries } from "@/api/jobs";
import { useOpenLayers } from "@/features/layers/use-open-layers";
import { useAccess } from "@/features/workspace/use-open-project";

// At module level, so the query keeps one Set until a job's answer changes.
function datasetNames(results: UseQueryResult<Job>[]): Set<string> {
  return new Set(results.flatMap((result) => (result.data ? [result.data.dataset] : [])));
}

/** The names of the Datasets the open area has a layer of, read from each layer's job. */
export function useAddedDatasets(): Set<string> {
  const layers = useOpenLayers();
  const { scope } = useAccess();
  return useQueries({ queries: layers.map((layer) => jobQueries.detail(layer.jobId, scope)), combine: datasetNames });
}
