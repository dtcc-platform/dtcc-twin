import { useQuery } from "@tanstack/react-query";
import { XIcon } from "lucide-react";
import { jobQueries } from "@/api/jobs";
import { Button } from "@/components/ui/button";
import { ImageLegend } from "./image-legend/image-legend.tsx";
import { layerStatus } from "./layer-status.ts";
import { useLayersStore, type ResultLayer } from "../layers-store.ts";

/** The results on the map, newest first, each with its job's status. */
export function LayerList() {
  const layers = useLayersStore((state) => state.layers);

  if (layers.length === 0) {
    return (
      <p className="px-1 text-sm text-muted-foreground">
        Nothing on the map yet. Run a Dataset with Add to area, and its result shows up here.
      </p>
    );
  }

  return (
    <ul className="flex flex-col gap-2">
      {layers.toReversed().map((layer) => (
        <LayerItem key={layer.jobId} layer={layer} />
      ))}
    </ul>
  );
}

function LayerItem({ layer }: { layer: ResultLayer }) {
  const job = useQuery(jobQueries.detail(layer.jobId));
  const { remove } = useLayersStore((state) => state.actions);

  return (
    <li className="flex items-center gap-3 rounded-xl border p-3">
      <span className="size-3 shrink-0 rounded-full" style={{ backgroundColor: layer.color }} aria-hidden />
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-medium">{layer.title}</p>
        <p className="text-xs text-muted-foreground">{job.isError ? job.error.message : layerStatus(job.data)}</p>
        {job.data?.state === "completed" && job.data.artifactFormat === "png" && <ImageLegend jobId={layer.jobId} />}
      </div>
      <Button
        variant="ghost"
        size="icon-sm"
        aria-label={`Remove ${layer.title} from the map`}
        onClick={() => {
          remove(layer.jobId);
        }}
      >
        <XIcon />
      </Button>
    </li>
  );
}
