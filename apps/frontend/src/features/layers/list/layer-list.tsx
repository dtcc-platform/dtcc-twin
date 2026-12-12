import { nextLayerColor, type Layer } from "@repo/contracts";
import { useMutation, useQuery } from "@tanstack/react-query";
import { ChevronRightIcon, ChevronUpIcon, EyeIcon, EyeOffIcon, LockOpenIcon } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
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
import { ColorPicker } from "./color-picker/color-picker.tsx";
import { ImageLegend } from "./image-legend/image-legend.tsx";
import { layerProblem } from "./layer-status.ts";

/** An area's layers, in the order they were added, each spinning until its job is done. */
export function LayerList({ layers }: { layers: Layer[] }) {
  const access = useAccess();

  return (
    <ul className="flex flex-col gap-1">
      {layers.map((layer) => (
        <LayerItem
          key={layer.id}
          layer={layer}
          access={access}
          // The color the backend gives a new layer beside the area's others.
          resetColor={nextLayerColor(layers.filter((other) => other.id !== layer.id).map((other) => other.color))}
        />
      ))}
    </ul>
  );
}

type LayerItemProps = { layer: Layer; access: Access; resetColor: string };

function LayerItem({ layer, access: { scope, canEdit }, resetColor }: LayerItemProps) {
  const [expanded, setExpanded] = useState(false);
  const job = useQuery(jobQueries.detail(layer.jobId, scope));
  const update = useMutation(layerMutations.update());
  const remove = useMutation(layerMutations.delete());
  const problem = job.isError ? job.error.message : layerProblem(job.data);
  const waiting = !job.isError && (!job.data || isActiveJob(job.data));

  return (
    <li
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
        {canEdit && (
          <>
            <Button
              variant="ghost"
              size="icon-sm"
              className="text-neutral-600 dark:text-muted-foreground"
              aria-label={layer.visible ? `Hide ${layer.name}` : `Show ${layer.name}`}
              disabled={update.isPending}
              onClick={() => {
                update.mutate({ id: layer.id, body: { visible: !layer.visible } }, { onError: changeFailed });
              }}
            >
              {layer.visible ? <EyeIcon /> : <EyeOffIcon />}
            </Button>
            {/* Locking a layer isn't there yet, so the lock only shows. */}
            <LockOpenIcon aria-hidden className="mx-1.5 size-4 shrink-0 text-neutral-400" />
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
          </>
        )}
      </div>
      {expanded && (
        <div className="flex flex-col gap-2 px-3 pb-3">
          {canEdit && (
            <div className="flex items-center gap-2.5">
              <LayerColor layer={layer} resetColor={resetColor} />
              <OpacitySlider layer={layer} />
            </div>
          )}
          {job.data?.state === "completed" && job.data.artifactFormat === "png" && (
            <ImageLegend jobId={layer.jobId} scope={scope} />
          )}
        </div>
      )}
    </li>
  );
}

function LayerColor({ layer, resetColor }: { layer: Layer; resetColor: string }) {
  const save = useMutation(layerMutations.update());
  // What was sent while it saves, so the swatch changes at once.
  const color = (save.isPending ? save.variables.body.color : undefined) ?? layer.color;

  return (
    <ColorPicker
      name={layer.name}
      color={color}
      resetColor={resetColor}
      onChange={(next) => {
        save.mutate({ id: layer.id, body: { color: next } }, { onError: changeFailed });
      }}
    />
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
          save.mutate(
            { id: layer.id, body: { opacity: (typeof value === "number" ? value : (value[0] ?? percent)) / 100 } },
            { onError: changeFailed },
          );
        }}
      />
      <span className="w-9 shrink-0 rounded-sm border bg-card py-0.5 text-center text-[10px] text-neutral-600 tabular-nums dark:text-muted-foreground">
        {percent}%
      </span>
    </div>
  );
}

function changeFailed(error: Error) {
  toast.error("Couldn't change the layer", { description: error.message });
}
