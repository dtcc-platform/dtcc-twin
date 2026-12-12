import type { Offer, QuestionContext } from "@repo/contracts";
import { useMutation, useQuery } from "@tanstack/react-query";
import { getRouteApi } from "@tanstack/react-router";
import { DownloadIcon, MapIcon } from "lucide-react";
import { toast } from "sonner";
import { areaMutations } from "@/api/areas";
import { jobMutations, type JobFile } from "@/api/jobs";
import { layerMutations } from "@/api/layers";
import { Button } from "@/components/ui/button";
import { areaLayers } from "@/features/layers/use-open-layers";
import { versionAreas } from "@/features/workspace/use-open-area";
import { projectVersions } from "@/features/workspace/use-open-version";
import { artifactFormatLabel } from "@/lib/artifact-formats";

const workspaceRoute = getRouteApi("/");

type OffersProps = {
  offers: Offer[];
  /** Where the answer's question was asked: its results' areas are in that version. */
  askedIn: QuestionContext | undefined;
};

/** What an answer lets the user do with its results: a row for each result, named, with a button for each offer. */
export function Offers({ offers, askedIn }: OffersProps) {
  const results = new Map<string, Offer[]>();
  for (const offer of offers) results.set(offer.jobId, [...(results.get(offer.jobId) ?? []), offer]);

  return (
    <ul className="flex flex-col gap-2">
      {[...results].map(([jobId, own]) => (
        <li key={jobId} className="flex flex-col gap-1">
          <p className="truncate text-xs text-muted-foreground">{own[0]?.title}</p>
          <div className="flex flex-wrap gap-2">
            {own.map((offer) =>
              offer.kind === "show-on-map" ? (
                <ShowOnMapButton key={offer.kind} offer={offer} askedIn={askedIn} />
              ) : (
                <DownloadButton
                  key={offer.kind}
                  jobId={offer.jobId}
                  file={offer.kind === "download-package" ? "package" : "artifact"}
                  label={offer.kind === "download-package" ? "Package" : artifactFormatLabel(offer.format)}
                />
              ),
            )}
          </div>
        </li>
      ))}
    </ul>
  );
}

type ShowOnMapButtonProps = { offer: Extract<Offer, { kind: "show-on-map" }>; askedIn: QuestionContext | undefined };

function ShowOnMapButton({ offer, askedIn }: ShowOnMapButtonProps) {
  const navigate = workspaceRoute.useNavigate();
  const projectId = askedIn?.projectId ?? null;
  const versionId = askedIn?.versionId ?? null;
  // Whether the area is still there is read from what its project and version have now, not from what was once
  // read of the area itself: a deleted version or area leaves the button off.
  const versions = useQuery({ ...projectVersions(projectId ?? ""), enabled: projectId !== null });
  const versionThere = versions.data?.items.some((version) => version.id === versionId) ?? false;
  const areas = useQuery({ ...versionAreas(versionId ?? ""), enabled: versionThere });
  const area = versionThere ? areas.data?.items.find((candidate) => candidate.id === offer.areaId) : undefined;
  const layers = useQuery({ ...areaLayers(offer.areaId), enabled: area !== undefined });
  const add = useMutation(layerMutations.create());
  const show = useMutation(areaMutations.update());
  const onMap =
    area !== undefined && area.visible && (layers.data?.items.some((layer) => layer.jobId === offer.jobId) ?? false);
  const failed = (error: Error) => toast.error("The layer couldn't be added", { description: error.message });

  /** Adds the layer unless the area has it, shows the area if it was hidden, and opens the area so it is seen. */
  async function showOnMap(areaId: string, areaShown: boolean, hasLayer: boolean) {
    if (!hasLayer) await add.mutateAsync({ areaId, body: { jobId: offer.jobId, name: offer.layerName } });
    // A layer of a hidden area is not drawn.
    if (!areaShown) await show.mutateAsync({ id: areaId, body: { visible: true } });
    await navigate({ search: (search) => ({ ...search, version: versionId ?? search.version, area: areaId }) });
  }

  return (
    <Button
      variant="outline"
      size="sm"
      disabled={area === undefined || !layers.isSuccess || onMap || add.isPending || show.isPending}
      onClick={() => {
        if (area === undefined || !layers.isSuccess) return;
        const hasLayer = layers.data.items.some((layer) => layer.jobId === offer.jobId);
        showOnMap(area.id, area.visible, hasLayer).catch(failed);
      }}
    >
      <MapIcon />
      {onMap ? "On map" : "Show on map"}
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
