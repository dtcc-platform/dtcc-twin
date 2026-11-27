import type { Layer } from "@repo/contracts";
import { useMutation, useQuery } from "@tanstack/react-query";
import { ChevronRightIcon, EyeIcon, EyeOffIcon, XIcon } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { jobQueries } from "@/api/jobs";
import { layerMutations } from "@/api/layers";
import { Button } from "@/components/ui/button";
import { Slider } from "@/components/ui/slider";
import { ImageLegend } from "./image-legend/image-legend.tsx";
import { layerStatus } from "./layer-status.ts";

/** An area's layers, in the order they were added, each with its job's status. */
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
  const onError = (error: Error) => toast.error("Couldn't change the layer", { description: error.message });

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
            <span className="block truncate text-xs text-muted-foreground">
              {job.isError ? job.error.message : layerStatus(job.data)}
            </span>
          </span>
        </button>
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label={layer.visible ? `Hide ${layer.name}` : `Show ${layer.name}`}
          disabled={update.isPending}
          onClick={() => {
            update.mutate({ id: layer.id, body: { visible: !layer.visible } }, { onError });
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
            remove.mutate(layer.id, { onError });
          }}
        >
          <XIcon />
        </Button>
      </div>
      {expanded && (
        <div className="flex flex-col gap-2 px-3 pb-3">
          <OpacitySlider
            // Starts over from the saved opacity when it changes, such as from another tab.
            key={layer.opacity}
            name={layer.name}
            opacity={layer.opacity}
            onCommit={(opacity) => {
              update.mutate({ id: layer.id, body: { opacity } }, { onError });
            }}
          />
          {job.data?.state === "completed" && job.data.artifactFormat === "png" && <ImageLegend jobId={layer.jobId} />}
        </div>
      )}
    </li>
  );
}

type OpacitySliderProps = { name: string; opacity: number; onCommit: (opacity: number) => void };

/** Follows the pointer in its own state, and reports the opacity once it is let go. */
function OpacitySlider({ name, opacity, onCommit }: OpacitySliderProps) {
  const [percent, setPercent] = useState(Math.round(opacity * 100));

  return (
    <div className="flex items-center gap-3">
      <Slider
        aria-label={`Opacity of ${name}`}
        value={percent}
        onValueChange={(value) => {
          setPercent(typeof value === "number" ? value : (value[0] ?? percent));
        }}
        onValueCommitted={(value) => {
          onCommit((typeof value === "number" ? value : (value[0] ?? percent)) / 100);
        }}
      />
      <span className="w-9 text-right text-xs text-muted-foreground tabular-nums">{percent}%</span>
    </div>
  );
}
