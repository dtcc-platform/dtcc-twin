import type { Layer as AreaLayer } from "@repo/contracts";
import { useQuery } from "@tanstack/react-query";
import { Layer, Source } from "react-map-gl/maplibre";
import { agentResultQueries } from "@/api/agent-results";
import { jobFileUrl, jobQueries } from "@/api/jobs";
import { useShownLayers } from "../use-open-layers.ts";

/** The open version's shown layers, on the map. */
export function ResultLayers() {
  return useShownLayers().map((layer) => {
    if (layer.jobId !== null) return <JobResult key={layer.id} layer={layer} jobId={layer.jobId} />;
    if (layer.agentResultId !== null) {
      return <AgentResult key={layer.id} layer={layer} agentResultId={layer.agentResultId} />;
    }
    return null;
  });
}

type JobLayerProps = { layer: AreaLayer; jobId: string };

/** One layer's result, once its job has completed with a file the map draws. */
function JobResult({ layer, jobId }: JobLayerProps) {
  const job = useQuery(jobQueries.detail(jobId));
  if (job.data?.state !== "completed") return null;
  if (job.data.artifactFormat === "geojson") return <JobGeoJsonResult layer={layer} jobId={jobId} />;
  if (job.data.artifactFormat === "png") return <ImageResult layer={layer} jobId={jobId} />;
  return null;
}

function JobGeoJsonResult({ layer, jobId }: JobLayerProps) {
  const geojson = useQuery(jobQueries.geojson(jobId));
  return geojson.data ? <GeoJsonResult layer={layer} data={geojson.data} /> : null;
}

/** A file the agent made: always GeoJSON when it is a layer, as nothing else of its places itself. */
function AgentResult({ layer, agentResultId }: { layer: AreaLayer; agentResultId: string }) {
  const geojson = useQuery(agentResultQueries.geojson(agentResultId));
  return geojson.data ? <GeoJsonResult layer={layer} data={geojson.data} /> : null;
}

/** The image stretched between its corners, which the artifact's metadata gives in longitude and latitude. */
function ImageResult({ layer, jobId }: JobLayerProps) {
  const metadata = useQuery(jobQueries.artifactMetadata(jobId));
  if (!metadata.data?.boundsWgs84) return null;

  const [west, south, east, north] = metadata.data.boundsWgs84;
  const id = `layer-${layer.id}`;
  return (
    <Source
      id={id}
      type="image"
      url={jobFileUrl(jobId, "artifact")}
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
function GeoJsonResult({ layer, data }: { layer: AreaLayer; data: GeoJSON.GeoJSON }) {
  const id = `layer-${layer.id}`;
  return (
    <Source id={id} type="geojson" data={data}>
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
