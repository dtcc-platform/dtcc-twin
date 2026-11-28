import type { Job } from "@repo/contracts";
import { drawsOnMap } from "@/lib/artifact-formats";

/** Why a layer's result won't show on the map; none while its job is still on its way, or once it shows. */
export function layerProblem(job: Job | undefined): string | undefined {
  switch (job?.state) {
    case "failed":
      return job.error ?? "The job failed";
    case "cancelled":
      return "The job was cancelled";
    case "completed":
      return drawsOnMap(job.artifactFormat) ? undefined : "No file the map can draw";
    default:
      return undefined;
  }
}
