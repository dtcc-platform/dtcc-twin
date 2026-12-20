import type { Layer as AreaLayer } from "@repo/contracts";
import { useQuery } from "@tanstack/react-query";
import { Layer, Source } from "react-map-gl/maplibre";
import { jobFileUrl, jobQueries } from "@/api/jobs";
import { useShownLayers } from "../use-open-layers.ts";
import { GlbResult } from "./glb/glb-result.tsx";

/** The open version's shown layers, on the map. */
export function ResultLayers() {
  return useShownLayers().map((layer) => <JobResult key={layer.id} layer={layer} />);
}

/** One layer's result, once its job has completed with a file the map draws. */
function JobResult({ layer }: { layer: AreaLayer }) {
  const job = useQuery(jobQueries.detail(layer.jobId));
  if (job.data?.state !== "completed") return null;
  if (job.data.artifactFormat === "geojson") return <GeoJsonResult layer={layer} />;
  if (job.data.artifactFormat === "png") return <ImageResult layer={layer} />;
  if (job.data.artifactFormat === "glb") return <GlbResult layer={layer} />;
  return null;
}

/** The image stretched between its corners, which the artifact's metadata gives in longitude and latitude. */
function ImageResult({ layer }: { layer: AreaLayer }) {
  const metadata = useQuery(jobQueries.artifactMetadata(layer.jobId));
  if (!metadata.data?.boundsWgs84) return null;

  const [west, south, east, north] = metadata.data.boundsWgs84;
  const id = `layer-${layer.id}`;
  return (
    <Source
      id={id}
      type="image"
      url={jobFileUrl(layer.jobId, "artifact")}
      coordinates={[
        [west, north],
        [east, north],
        [east, south],
        [west, south],
      ]}
    >
      <Layer id={`${id}-image`} type="raster" paint={{ "raster-opacity": layer.opacity }} />
    </Source>
  );
}

/** Areas filled, lines and area outlines drawn, and points as dots, all in the layer's color and opacity. */
function GeoJsonResult({ layer }: { layer: AreaLayer }) {
  const geojson = useQuery(jobQueries.geojson(layer.jobId));
  if (!geojson.data) return null;

  const id = `layer-${layer.id}`;
  return (
    <Source id={id} type="geojson" data={geojson.data}>
      <Layer
        id={`${id}-areas`}
        type="fill"
        filter={["==", ["geometry-type"], "Polygon"]}
        paint={{ "fill-color": layer.color, "fill-opacity": 0.25 * layer.opacity }}
      />
      <Layer
        id={`${id}-lines`}
        type="line"
        filter={["!=", ["geometry-type"], "Point"]}
        paint={{ "line-color": layer.color, "line-width": 2, "line-opacity": layer.opacity }}
      />
      <Layer
        id={`${id}-points`}
        type="circle"
        filter={["==", ["geometry-type"], "Point"]}
        paint={{
          "circle-color": layer.color,
          "circle-radius": 4,
          "circle-opacity": layer.opacity,
          "circle-stroke-color": "#ffffff",
          "circle-stroke-width": 1,
          "circle-stroke-opacity": layer.opacity,
        }}
      />
    </Source>
  );
}
