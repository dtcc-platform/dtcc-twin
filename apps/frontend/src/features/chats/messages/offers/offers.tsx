import type { Offer, QuestionContext } from "@repo/contracts";
import { useMutation, useQuery } from "@tanstack/react-query";
import { getRouteApi } from "@tanstack/react-router";
import { DownloadIcon, MapIcon } from "lucide-react";
import { toast } from "sonner";
import { agentResultMutations } from "@/api/agent-results";
import { areaMutations } from "@/api/areas";
import { jobMutations, type JobFile } from "@/api/jobs";
import { layerMutations } from "@/api/layers";
import { Button } from "@/components/ui/button";
import { areaLayers } from "@/features/layers/use-open-layers";
import { versionAreas } from "@/features/workspace/use-open-area";
import { projectVersions } from "@/features/workspace/use-open-version";
import { artifactFormatLabel } from "@/lib/artifact-formats";
import { resultLayer, type MapOffer } from "./result-layer.ts";

const workspaceRoute = getRouteApi("/");

type OffersProps = {
  offers: Offer[];
  /** Where the answer's question was asked: its results' areas are in that version. */
  askedIn: QuestionContext;
};

/** The id of the result an offer is about: a job's, or that of a file the agent made. */
function resultOf(offer: Offer): string {
  return "jobId" in offer ? offer.jobId : offer.agentResultId;
}

/** What an answer lets the user do with its results: a row for each result, named, with a button for each offer. */
export function Offers({ offers, askedIn }: OffersProps) {
  const results = new Map<string, Offer[]>();
  for (const offer of offers) results.set(resultOf(offer), [...(results.get(resultOf(offer)) ?? []), offer]);

  return (
    <ul className="flex flex-col gap-2">
      {[...results].map(([resultId, own]) => (
        <li key={resultId} className="flex flex-col gap-1">
          <p className="truncate text-xs text-muted-foreground">{own[0]?.title}</p>
          <div className="flex flex-wrap gap-2">
            {own.map((offer) => (
              <OfferButton
                key={"areaId" in offer ? `${offer.kind}:${offer.areaId}` : offer.kind}
                offer={offer}
                askedIn={askedIn}
              />
            ))}
          </div>
        </li>
      ))}
    </ul>
  );
}

function OfferButton({ offer, askedIn }: { offer: Offer; askedIn: QuestionContext }) {
  switch (offer.kind) {
    case "show-on-map":
    case "show-agent-result-on-map":
      return <ShowOnMapButton offer={offer} askedIn={askedIn} />;
    case "download-package":
      return <DownloadButton jobId={offer.jobId} file="package" label="Package" />;
    case "download-artifact":
      return <DownloadButton jobId={offer.jobId} file="artifact" label={artifactFormatLabel(offer.format)} />;
    case "download-agent-result":
      return <AgentResultDownloadButton id={offer.agentResultId} label={artifactFormatLabel(offer.format)} />;
  }
}

type ShowOnMapButtonProps = { offer: MapOffer; askedIn: QuestionContext };

function ShowOnMapButton({ offer, askedIn }: ShowOnMapButtonProps) {
  const navigate = workspaceRoute.useNavigate();
  const { projectId, versionId } = askedIn;
  // Whether the area is still there is read from what its project and version have now, not from what was once
  // read of the area itself: a deleted version or area leaves the button off.
  const versions = useQuery({ ...projectVersions(projectId ?? ""), enabled: projectId !== null });
  const versionThere = versions.data?.items.some((version) => version.id === versionId) ?? false;
  const areas = useQuery({ ...versionAreas(versionId ?? ""), enabled: versionThere });
  const area = versionThere ? areas.data?.items.find((candidate) => candidate.id === offer.areaId) : undefined;
  const layers = useQuery({ ...areaLayers(offer.areaId), enabled: area !== undefined });
  const add = useMutation(layerMutations.create());
  const showLayer = useMutation(layerMutations.update());
  const showArea = useMutation(areaMutations.update());
  // What the layer shows: the job's result, or the file the agent made.
  const source = offer.kind === "show-on-map" ? { jobId: offer.jobId } : { agentResultId: offer.agentResultId };
  const layer = resultLayer(layers.data?.items ?? [], offer);
  const onMap = area !== undefined && area.visible && layer?.visible === true;
  const failed = (error: Error) => toast.error("The layer couldn't be added", { description: error.message });

  /**
   * Adds the layer unless the area has it, shows the layer and the area if they were hidden, and opens the area so
   * it is seen.
   */
  async function showOnMap(areaId: string, areaShown: boolean) {
    if (layer === undefined) await add.mutateAsync({ areaId, body: { ...source, name: offer.layerName } });
    else if (!layer.visible) await showLayer.mutateAsync({ id: layer.id, body: { visible: true } });
    // A layer of a hidden area is not drawn.
    if (!areaShown) await showArea.mutateAsync({ id: areaId, body: { visible: true } });
    await navigate({ search: (search) => ({ ...search, version: versionId ?? search.version, area: areaId }) });
  }

  return (
    <Button
      variant="outline"
      size="sm"
      disabled={
        area === undefined || !layers.isSuccess || onMap || add.isPending || showLayer.isPending || showArea.isPending
      }
      onClick={() => {
        if (area === undefined || !layers.isSuccess) return;
        showOnMap(area.id, area.visible).catch(failed);
      }}
    >
      <MapIcon />
      {onMap ? "On map" : "Show on map"}
    </Button>
  );
}

function AgentResultDownloadButton({ id, label }: { id: string; label: string }) {
  const download = useMutation(agentResultMutations.download());

  return (
    <Button
      variant="outline"
      size="sm"
      disabled={download.isPending}
      onClick={() => {
        download.mutate(id, { onError: (error) => toast.error(error.message) });
      }}
    >
      <DownloadIcon />
      {label}
    </Button>
  );
}

function DownloadButton({ jobId, file, label }: { jobId: string; file: JobFile; label: string }) {
  const download = useMutation(jobMutations.download());

  return (
    <Button
      variant="outline"
      size="sm"
      disabled={download.isPending}
      onClick={() => {
        download.mutate({ id: jobId, file }, { onError: (error) => toast.error(error.message) });
      }}
    >
      <DownloadIcon />
      {label}
    </Button>
  );
}
