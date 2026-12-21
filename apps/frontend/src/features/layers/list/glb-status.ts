import type { Job, JobArtifactMetadata, Layer } from "@repo/contracts";
import { useQuery } from "@tanstack/react-query";
import type { Scope } from "@/api/client/scope";
import { jobQueries } from "@/api/jobs";
import { glbModelQuery, glbPlacement, type GlbPlacement } from "../glb.ts";

/** What can stop a GLB layer from showing, in the order glbProblem checks them. */
export type GlbProblems = {
  metadataError: Error | null;
  /** Undefined while the metadata loads. */
  placement: GlbPlacement | undefined;
  modelError: Error | null;
};

/** Why a GLB layer won't show on the map; none while its metadata loads, or once it shows. */
export function glbProblem({ metadataError, placement, modelError }: GlbProblems): string | undefined {
  if (metadataError) return metadataError.message;
  if (placement && "problem" in placement) return placement.problem;
  return modelError?.message;
}

export type GlbLoadingInputs = {
  /** The map shows the layer, whether or not it shows its area. */
  shown: boolean;
  problem: string | undefined;
  modelReady: boolean;
};

/** Whether a GLB layer's row spins: while a shown layer waits for its model, unless something stops it showing. */
export function glbLoading({ shown, problem, modelReady }: GlbLoadingInputs): boolean {
  return shown && problem === undefined && !modelReady;
}

export type GlbLegendInputs = {
  metadata: Pick<JobArtifactMetadata, "legend"> | undefined;
  metadataError: Error | null;
};

/** Whether a GLB layer's row shows a legend. A failed refetch keeps the old metadata, whose error the row already shows. */
export function glbLegendReady({ metadata, metadataError }: GlbLegendInputs): boolean {
  return metadataError === null && metadata !== undefined && metadata.legend !== null;
}

export type GlbStatus = {
  problem: string | undefined;
  /** A shown layer waiting for its model: the metadata, the download, the 3D code and the conversion. */
  loading: boolean;
  /** The row shows the metadata's legend. */
  legendReady: boolean;
};

/**
 * A layer's GLB status, for a completed GLB job; for any other, none. It never starts a download, which only the map
 * does for a layer it shows.
 */
export function useGlbStatus(layer: Layer, job: Job | undefined, scope: Scope): GlbStatus {
  const isGlb = job?.state === "completed" && job.artifactFormat === "glb";
  const metadata = useQuery({ ...jobQueries.artifactMetadata(layer.jobId, scope), enabled: isGlb });
  // trap: a disabled observer still sees metadata another layer cached, such as a PNG's.
  const loaded = isGlb ? metadata.data : undefined;
  const placement = loaded && glbPlacement(loaded);
  const origin = layer.visible && placement && "origin" in placement ? placement.origin : null;
  const model = useQuery({ ...glbModelQuery(layer.jobId, origin, scope), enabled: false });

  if (!isGlb) return { problem: undefined, loading: false, legendReady: false };
  const problem = glbProblem({ metadataError: metadata.error, placement, modelError: model.error });
  return {
    problem,
    loading: glbLoading({ shown: layer.visible, problem, modelReady: model.data !== undefined }),
    legendReady: glbLegendReady({ metadata: loaded, metadataError: metadata.error }),
  };
}
