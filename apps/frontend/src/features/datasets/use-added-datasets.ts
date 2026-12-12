import type { Job } from "@repo/contracts";
import { useQueries, type UseQueryResult } from "@tanstack/react-query";
import { jobQueries } from "@/api/jobs";
import { useOpenLayers } from "@/features/layers/use-open-layers";

// At module level, so the query keeps one Set until a job's answer changes.
function datasetNames(results: UseQueryResult<Job>[]): Set<string> {
  return new Set(results.flatMap((result) => (result.data ? [result.data.dataset] : [])));
}

/** The names of the Datasets the open area has a layer of, read from each layer's job. */
export function useAddedDatasets(): Set<string> {
  const layers = useOpenLayers();
  // A layer that shows a file the agent made has no job, and so no Dataset.
  const jobIds = layers.flatMap((layer) => (layer.jobId === null ? [] : [layer.jobId]));
  return useQueries({ queries: jobIds.map((jobId) => jobQueries.detail(jobId)), combine: datasetNames });
}
