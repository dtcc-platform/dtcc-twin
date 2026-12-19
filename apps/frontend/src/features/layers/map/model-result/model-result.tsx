import type { Layer as AreaLayer } from "@repo/contracts";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useMemo } from "react";
import { Layer } from "react-map-gl/maplibre";
import type { Scope } from "@/api/client/scope";
import { jobQueries } from "@/api/jobs";
import { modelLayer } from "./model-layer.ts";
import { modelMatrix } from "./model-placement.ts";

let drawnCount = 0;

/** A GLB result in 3D, placed by its artifact's metadata. */
export function ModelResult({ layer, scope }: { layer: AreaLayer; scope: Scope }) {
  const metadata = useQuery(jobQueries.artifactMetadata(layer.jobId, scope));
  const model = useQuery(jobQueries.model(layer.jobId, scope));

  const placement = metadata.data?.modelPlacement;
  const matrix = useMemo(() => (placement ? modelMatrix(placement) : null), [placement]);
  // A copy: the cached scene may be drawn by another layer of the same job, with its own color and opacity.
  const drawn = useMemo(
    () =>
      model.data && matrix
        ? modelLayer(`layer-${layer.id}-model-${String(++drawnCount)}`, model.data.clone(), matrix)
        : null,
    [layer.id, model.data, matrix],
  );

  // Three.js's materials live outside React: keep them in step with the layer's color and opacity.
  useEffect(() => {
    drawn?.paint(layer.color, layer.opacity);
  }, [drawn, layer.color, layer.opacity]);

  if (!drawn) return null;
  // trap: react-map-gl adds a custom layer once and ignores later props, so a new one needs a new key and map id.
  return <Layer key={drawn.layer.id} {...drawn.layer} />;
}
