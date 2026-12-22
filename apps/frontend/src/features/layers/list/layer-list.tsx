import { nextLayerColor, type Layer } from "@repo/contracts";
import { useMutation, useQuery } from "@tanstack/react-query";
import { ChevronRightIcon, ChevronUpIcon, EyeIcon, EyeOffIcon } from "lucide-react";
import { useState } from "react";
import { isActiveJob, jobQueries } from "@/api/jobs";
import { layerMutations } from "@/api/layers";
import { MoreButton } from "@/components/common/more-button";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Slider } from "@/components/ui/slider";
import { Spinner } from "@/components/ui/spinner";
import type { Access } from "@/features/workspace/access";
import { useAccess } from "@/features/workspace/use-open-project";
import { scrollIntoView } from "@/lib/scroll-into-view";
import { ColorPicker } from "./color-picker/color-picker.tsx";
import { ImageLegend } from "./image-legend/image-legend.tsx";
import { layerProblem } from "./layer-status.ts";
import { changeFailed, useLayerChange } from "./use-layer-change.ts";

/** An area's layers, in the order they were added, each spinning until its job is done and, while shown, its 3D model has loaded. */
export function LayerList({ layers }: { layers: Layer[] }) {
  const access = useAccess();
  // Layers that arrive after the first render were just added, and scroll into view.
  const [firstIds] = useState(() => new Set(layers.map((layer) => layer.id)));

  return (
    <ul className="flex flex-col gap-1">
      {layers.map((layer) => (
        <LayerItem
          key={layer.id}
          layer={layer}
          access={access}
          added={!firstIds.has(layer.id)}
          // The color the backend gives a new layer beside the area's others.
          resetColor={nextLayerColor(layers.filter((other) => other.id !== layer.id).map((other) => other.color))}
        />
      ))}
    </ul>
  );
}

type LayerItemProps = { layer: Layer; access: Access; added: boolean; resetColor: string };

function LayerItem({ layer, access: { scope, canEdit }, added, resetColor }: LayerItemProps) {
  const [expanded, setExpanded] = useState(false);
  const job = useQuery(jobQueries.detail(layer.jobId, scope));
  const view = useLayerChange(canEdit);
  const remove = useMutation(layerMutations.delete());
  const format = job.data?.state === "completed" ? job.data.artifactFormat : null;
  // The map's own query, for its progress and its error.
  const model = useQuery({ ...jobQueries.model(layer.jobId, scope), enabled: format === "glb" && layer.visible });
  const problem = job.isError ? job.error.message : (layerProblem(job.data) ?? model.error?.message);
  const waiting = model.isFetching || (!job.isError && (!job.data || isActiveJob(job.data)));

  return (
    <li
      ref={added ? scrollIntoView : undefined}
      className="rounded-lg hover:bg-muted data-expanded:bg-neutral-200 dark:data-expanded:bg-muted"
      data-expanded={expanded || undefined}
    >
      <div className="flex items-center pr-1">
        <button
          type="button"
          aria-expanded={expanded}
          className="flex min-w-0 flex-1 items-center gap-2 rounded-lg py-1.5 pl-2 text-left outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
          onClick={() => {
            setExpanded(!expanded);
          }}
        >
          {expanded ? <ChevronUpIcon className="size-4 shrink-0" /> : <ChevronRightIcon className="size-4 shrink-0" />}
          <span className="min-w-0 flex-1">
            <span className="block truncate text-[13px]">{layer.name}</span>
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
          className="text-neutral-600 dark:text-muted-foreground"
          aria-label={layer.visible ? `Hide ${layer.name}` : `Show ${layer.name}`}
          disabled={view.pending !== undefined}
          onClick={() => {
            view.change(layer.id, { visible: !layer.visible });
          }}
        >
          {layer.visible ? <EyeIcon /> : <EyeOffIcon />}
        </Button>
        {canEdit && (
          <DropdownMenu>
            <DropdownMenuTrigger render={<MoreButton name={layer.name} />} />
            <DropdownMenuContent side="right" align="start" className="w-48">
              <DropdownMenuItem
                variant="destructive"
                disabled={remove.isPending}
                onClick={() => {
                  remove.mutate(layer.id, { onError: changeFailed });
                }}
              >
                Delete
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        )}
      </div>
      {expanded && (
        <div className="flex flex-col gap-2 px-3 pb-3">
          <div className="flex items-center gap-2.5">
            <LayerColor layer={layer} canEdit={canEdit} resetColor={resetColor} />
            <OpacitySlider layer={layer} canEdit={canEdit} />
          </div>
          {(format === "png" || format === "glb") && <ImageLegend jobId={layer.jobId} scope={scope} />}
        </div>
      )}
    </li>
  );
}

function LayerColor({ layer, canEdit, resetColor }: { layer: Layer; canEdit: boolean; resetColor: string }) {
  const view = useLayerChange(canEdit);
  // What was sent while it saves, so the swatch changes at once.
  const color = view.pending?.color ?? layer.color;

  return (
    <ColorPicker
      name={layer.name}
      color={color}
      resetColor={resetColor}
      onChange={(next) => {
        view.change(layer.id, { color: next });
      }}
    />
  );
}

/** Follows the pointer in a draft of its own, and changes the opacity once it is let go. */
function OpacitySlider({ layer, canEdit }: { layer: Layer; canEdit: boolean }) {
  const view = useLayerChange(canEdit);
  const [draft, setDraft] = useState<number | null>(null);
  // The draft while dragging, what was sent while it saves, and the layer's opacity otherwise.
  const opacity = draft ?? view.pending?.opacity ?? layer.opacity;
  const percent = Math.round(opacity * 100);

  return (
    <div className="flex min-w-0 flex-1 items-center gap-2.5">
      <Slider
        className="[&_[data-slot=slider-range]]:bg-neutral-600 dark:[&_[data-slot=slider-range]]:bg-neutral-300 [&_[data-slot=slider-track]]:bg-neutral-400/50"
        thumbLabel={`Opacity of ${layer.name}`}
        value={percent}
        onValueChange={(value) => {
          setDraft((typeof value === "number" ? value : (value[0] ?? percent)) / 100);
        }}
        onValueCommitted={(value) => {
          setDraft(null);
          view.change(layer.id, { opacity: (typeof value === "number" ? value : (value[0] ?? percent)) / 100 });
        }}
      />
      <span className="w-9 shrink-0 rounded-sm border bg-card py-0.5 text-center text-[10px] text-neutral-600 tabular-nums dark:text-muted-foreground">
        {percent}%
      </span>
    </div>
  );
}
