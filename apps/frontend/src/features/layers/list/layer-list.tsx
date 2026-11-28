import type { Layer } from "@repo/contracts";
import { useMutation, useQuery } from "@tanstack/react-query";
import { ChevronRightIcon, EyeIcon, EyeOffIcon, XIcon } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { isActiveJob, jobQueries } from "@/api/jobs";
import { layerMutations } from "@/api/layers";
import { Button } from "@/components/ui/button";
import { Slider } from "@/components/ui/slider";
import { Spinner } from "@/components/ui/spinner";
import { ImageLegend } from "./image-legend/image-legend.tsx";
import { layerProblem } from "./layer-status.ts";

/** An area's layers, in the order they were added, each spinning until its job is done. */
export function LayerList({ layers }: { layers: Layer[] }) {
  return (
    <ul className="flex flex-col gap-1">
      {layers.map((layer) => (
        <LayerItem key={layer.id} layer={layer} />
      ))}
    </ul>
  );
}

function LayerItem({ layer }: { layer: Layer }) {
  const [expanded, setExpanded] = useState(false);
  const job = useQuery(jobQueries.detail(layer.jobId));
  const update = useMutation(layerMutations.update());
  const remove = useMutation(layerMutations.delete());
  const problem = job.isError ? job.error.message : layerProblem(job.data);
  const waiting = !job.isError && (!job.data || isActiveJob(job.data));

  return (
    <li className="rounded-lg hover:bg-muted data-expanded:bg-muted" data-expanded={expanded || undefined}>
      <div className="flex items-center pr-1">
        <button
          type="button"
          aria-expanded={expanded}
          className="flex min-w-0 flex-1 items-center gap-2 rounded-lg py-1.5 pl-2 text-left outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
          onClick={() => {
            setExpanded(!expanded);
          }}
        >
          <ChevronRightIcon className="size-4 shrink-0 transition-transform in-aria-expanded:rotate-90" />
          <span className="size-3 shrink-0 rounded-full" style={{ backgroundColor: layer.color }} aria-hidden />
          <span className="min-w-0 flex-1">
            <span className="block truncate text-sm">{layer.name}</span>
            {problem && (
              <span className="line-clamp-2 text-xs text-muted-foreground" title={problem}>
                {problem}
              </span>
            )}
          </span>
          {waiting && <Spinner className="mr-1 size-3.5 text-muted-foreground" />}
        </button>
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label={layer.visible ? `Hide ${layer.name}` : `Show ${layer.name}`}
          disabled={update.isPending}
          onClick={() => {
            update.mutate({ id: layer.id, body: { visible: !layer.visible } }, { onError: changeFailed });
          }}
        >
          {layer.visible ? <EyeIcon /> : <EyeOffIcon />}
        </Button>
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label={`Remove ${layer.name}`}
          disabled={remove.isPending}
          onClick={() => {
            remove.mutate(layer.id, { onError: changeFailed });
          }}
        >
          <XIcon />
        </Button>
      </div>
      {expanded && (
        <div className="flex flex-col gap-2 px-3 pb-3">
          <OpacitySlider layer={layer} />
          {job.data?.state === "completed" && job.data.artifactFormat === "png" && <ImageLegend jobId={layer.jobId} />}
        </div>
      )}
    </li>
  );
}

/** Follows the pointer in a draft of its own, and saves the opacity once it is let go. */
function OpacitySlider({ layer }: { layer: Layer }) {
  const save = useMutation(layerMutations.update());
  const [draft, setDraft] = useState<number | null>(null);
  // The draft while dragging, what was sent while it saves, and the saved opacity otherwise.
  const opacity = draft ?? (save.isPending ? save.variables.body.opacity : undefined) ?? layer.opacity;
  const percent = Math.round(opacity * 100);

  return (
    <div className="flex items-center gap-3">
      <Slider
        thumbLabel={`Opacity of ${layer.name}`}
        value={percent}
        onValueChange={(value) => {
          setDraft((typeof value === "number" ? value : (value[0] ?? percent)) / 100);
        }}
        onValueCommitted={(value) => {
          setDraft(null);
          save.mutate(
            { id: layer.id, body: { opacity: (typeof value === "number" ? value : (value[0] ?? percent)) / 100 } },
            { onError: changeFailed },
          );
        }}
      />
      <span className="w-9 text-right text-xs text-muted-foreground tabular-nums">{percent}%</span>
    </div>
  );
}

function changeFailed(error: Error) {
  toast.error("Couldn't change the layer", { description: error.message });
}
