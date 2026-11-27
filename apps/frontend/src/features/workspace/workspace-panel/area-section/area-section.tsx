import type { Area } from "@repo/contracts";
import { useMutation } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { EyeIcon, EyeOffIcon, SquareDashedIcon } from "lucide-react";
import { useMap } from "react-map-gl/maplibre";
import { toast } from "sonner";
import { areaMutations } from "@/api/areas";
import { Button } from "@/components/ui/button";
import { useAreaStore } from "@/features/area/area-store";
import { workspaceMapId } from "@/features/workspace/map/map-view";
import { useOpenArea } from "@/features/workspace/use-open-area";
import { PanelSection } from "@/features/workspace/workspace-panel/panel-section";
import { useWorkspaceStore } from "@/features/workspace/workspace-store";

/** The open version's areas; choosing one opens it and moves the map to it, and + draws a new one. */
export function AreaSection() {
  const { versionId, areas, area: open } = useOpenArea();
  const drawing = useAreaStore((state) => state.drawing);
  const { startDrawing, cancelDrawing } = useAreaStore((state) => state.actions);
  const { openBounds } = useWorkspaceStore((state) => state.actions);

  return (
    <PanelSection
      title="Areas"
      count={areas.length}
      addLabel="Draw an area"
      addPressed={drawing !== null}
      onAdd={
        versionId === null
          ? undefined
          : () => {
              if (drawing) {
                cancelDrawing();
                return;
              }
              startDrawing();
              openBounds();
            }
      }
    >
      {areas.length > 0 && (
        <ul className="flex max-h-64 flex-col gap-1 overflow-y-auto">
          {areas.map((area) => (
            <AreaRow key={area.id} area={area} open={area.id === open?.id} />
          ))}
        </ul>
      )}
    </PanelSection>
  );
}

function AreaRow({ area, open }: { area: Area; open: boolean }) {
  const navigate = useNavigate();
  const map = useMap()[workspaceMapId];
  const update = useMutation(areaMutations.update());

  return (
    <li
      data-open={open || undefined}
      className="flex items-center rounded-lg pr-1 hover:bg-muted data-open:bg-primary/10 data-open:text-primary"
    >
      <button
        type="button"
        aria-current={open || undefined}
        className="flex min-w-0 flex-1 items-center gap-2 rounded-lg py-1.5 pl-3 text-left text-sm outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
        onClick={() => {
          void navigate({ to: "/", search: (search) => ({ ...search, area: area.id }) });
          const { west, south, east, north } = area.box;
          map?.fitBounds(
            [
              [west, south],
              [east, north],
            ],
            // Clear of the Workspace panel on the left.
            { padding: { top: 100, bottom: 100, left: 380, right: 100 }, maxZoom: 17 },
          );
        }}
      >
        <SquareDashedIcon className="size-4 shrink-0" />
        <span className="truncate">{area.name}</span>
      </button>
      <Button
        variant="ghost"
        size="icon-sm"
        aria-label={area.visible ? `Hide ${area.name}` : `Show ${area.name}`}
        aria-pressed={!area.visible}
        disabled={update.isPending}
        onClick={() => {
          update.mutate(
            { id: area.id, body: { visible: !area.visible } },
            { onError: (error) => toast.error("Couldn't change the area", { description: error.message }) },
          );
        }}
      >
        {area.visible ? <EyeIcon /> : <EyeOffIcon />}
      </Button>
    </li>
  );
}
