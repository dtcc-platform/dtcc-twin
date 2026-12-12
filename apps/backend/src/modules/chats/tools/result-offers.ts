import type { AgentResult, Area, Job, Offer } from "@repo/contracts";
import { drawsOnMap } from "./drawable-formats.js";

/**
 * What an answer lets the user do with a job's result: put it on the map of the area it was run on when the map
 * can draw its file, and download its package and that file. With no `area`, only the downloads.
 */
export function jobOffers(job: Job, datasetTitle: string, area: Area | undefined): Offer[] {
  const title = area ? `${datasetTitle} on "${area.name}"` : datasetTitle;
  const { id: jobId, artifactFormat: format } = job;
  return [
    ...(area && drawsOnMap(format)
      ? [{ kind: "show-on-map" as const, jobId, areaId: area.id, layerName: datasetTitle, title }]
      : []),
    { kind: "download-package", jobId, title },
    ...(format === null ? [] : [{ kind: "download-artifact" as const, jobId, format, title }]),
  ];
}

/** What an answer lets the user do with a file the agent made: download it, and show it when the map can draw it. */
export function agentResultOffers({ id, title, format, areaId }: AgentResult): Offer[] {
  return [
    ...(format === "geojson" && areaId !== null
      ? [{ kind: "show-agent-result-on-map" as const, agentResultId: id, areaId, layerName: title, title }]
      : []),
    { kind: "download-agent-result", agentResultId: id, format, title },
  ];
}
